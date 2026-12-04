import { Unzip, UnzipInflate, type UnzipFile } from 'fflate';
import { CareerPilotError } from '@careerpilot/core';

/**
 * DOCX text extraction with archive safety limits:
 * - at most MAX_ENTRIES entries are looked at;
 * - only word/document.xml is decompressed, and decompression stops at MAX_XML_BYTES (so a
 *   zip bomb cannot exhaust memory, whatever sizes the archive declares);
 * - XML with a DOCTYPE or entity declaration is refused (no entity expansion, no external
 *   references);
 * - nothing is written to disk and no embedded object, macro or link is opened.
 */
export const DOCX_LIMITS = { maxEntries: 2_000, maxXmlBytes: 16 * 1024 * 1024 };

export interface DocxText {
  text: string;
  warnings: string[];
}

function decodeEntities(s: string): string {
  return s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[0-9a-fA-F]+);/g, (m, e: string) => {
    switch (e) {
      case 'lt':
        return '<';
      case 'gt':
        return '>';
      case 'amp':
        return '&';
      case 'quot':
        return '"';
      case 'apos':
        return "'";
      default: {
        const code = e.startsWith('#x') ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code > 0 && code <= 0x10ffff
          ? String.fromCodePoint(code)
          : m;
      }
    }
  });
}

/** Converts WordprocessingML to Markdown-like text: headings, list items and paragraphs. */
export function documentXmlToText(xml: string): string {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new CareerPilotError(
      'VALIDATION',
      'This document contains XML declarations CareerPilot does not accept.',
    );
  }
  const body = /<w:body[\s>][\s\S]*<\/w:body>/.exec(xml)?.[0] ?? xml;
  const out: string[] = [];
  for (const para of body.split(/<\/w:p>/)) {
    const start = para.lastIndexOf('<w:p');
    if (start < 0) continue;
    const p = para.slice(start);
    let text = '';
    for (const m of p.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:(tab|br|cr)\b[^>]*\/>/g)) {
      if (m[1] !== undefined) text += decodeEntities(m[1]);
      else text += m[2] === 'tab' ? '\t' : '\n';
    }
    text = text.replace(/[ \t]+/g, ' ').trim();
    if (!text) {
      out.push('');
      continue;
    }
    const style = /<w:pStyle\s+w:val="([^"]+)"/.exec(p)?.[1] ?? '';
    const heading = /^(heading|title|subtitle)\s*(\d)?$/i.exec(style.replace(/[-_]/g, ''));
    if (heading) {
      const level =
        heading[1]?.toLowerCase() === 'title' ? 1 : Math.min(6, Number(heading[2] ?? 2));
      out.push(`${'#'.repeat(level)} ${text}`);
    } else if (/<w:numPr>/.test(p) || /^list/i.test(style)) {
      out.push(`- ${text}`);
    } else {
      out.push(text);
    }
  }
  return out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

export function extractDocx(bytes: Uint8Array): DocxText {
  const chunks: Uint8Array[] = [];
  let xmlBytes = 0;
  let entries = 0;
  let found = false;
  let failure: string | null = null;
  const unzip = new Unzip();
  unzip.register(UnzipInflate);
  unzip.onfile = (file: UnzipFile) => {
    entries++;
    if (entries > DOCX_LIMITS.maxEntries) {
      failure = `The document has more than ${DOCX_LIMITS.maxEntries} parts.`;
      return;
    }
    if (file.name !== 'word/document.xml' || found) return;
    found = true;
    if (file.originalSize !== undefined && file.originalSize > DOCX_LIMITS.maxXmlBytes) {
      failure = 'The document text is too large.';
      return;
    }
    file.ondata = (err, data) => {
      if (err) {
        failure = 'The document archive is damaged.';
        return;
      }
      xmlBytes += data.length;
      if (xmlBytes > DOCX_LIMITS.maxXmlBytes) {
        failure = 'The document text expands beyond the size limit (possible zip bomb).';
        file.terminate();
        return;
      }
      chunks.push(data);
    };
    file.start();
  };
  try {
    unzip.push(bytes, true);
  } catch {
    throw new CareerPilotError(
      'VALIDATION',
      'This DOCX file is damaged, encrypted or not a Word document.',
    );
  }
  if (failure) throw new CareerPilotError('VALIDATION', failure);
  if (!found)
    throw new CareerPilotError(
      'VALIDATION',
      'This file is a ZIP archive but not a Word (.docx) document.',
    );
  const xml = Buffer.concat(chunks).toString('utf8');
  return { text: documentXmlToText(xml), warnings: [] };
}
