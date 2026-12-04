import { createHash } from 'node:crypto';
import {
  closeSync,
  fstatSync,
  openSync,
  readSync,
  realpathSync,
  statSync,
  constants,
} from 'node:fs';
import { basename, extname } from 'node:path';
import { CareerPilotError } from '@careerpilot/core';
import { extractDocx } from './docx.js';
import { extractPdf } from './pdf.js';

export const RESUME_MAX_BYTES = 10 * 1024 * 1024;

export type ResumeFormat = 'markdown' | 'text' | 'docx' | 'pdf';

export interface ExtractedResume {
  fileName: string;
  format: ResumeFormat;
  sizeBytes: number;
  sha256: string;
  text: string;
  pageCount: number | null;
  quality: 'ok' | 'partial' | 'unreadable';
  warnings: string[];
}

const EXTENSIONS: Record<string, ResumeFormat> = {
  '.md': 'markdown',
  '.markdown': 'markdown',
  '.txt': 'text',
  '.docx': 'docx',
  '.pdf': 'pdf',
};

/** Checks the declared type (extension) against the file's actual bytes. */
export function detectResumeFormat(fileName: string, bytes: Uint8Array): ResumeFormat {
  const ext = extname(fileName).toLowerCase();
  if (ext === '.doc' || ext === '.rtf' || ext === '.odt' || ext === '.pages') {
    throw new CareerPilotError(
      'VALIDATION',
      `${ext} files are not supported. Save the resume as DOCX, PDF or Markdown.`,
    );
  }
  const format = EXTENSIONS[ext];
  if (!format) {
    throw new CareerPilotError(
      'VALIDATION',
      'Supported resume formats: .md, .markdown, .txt, .docx, .pdf',
    );
  }
  const head = Buffer.from(bytes.subarray(0, 8));
  const isPdf = head.subarray(0, 5).toString('latin1') === '%PDF-';
  const isZip = head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04;
  if (format === 'pdf' && !isPdf)
    throw new CareerPilotError('VALIDATION', 'This file is named .pdf but is not a PDF.');
  if (format === 'docx' && !isZip)
    throw new CareerPilotError(
      'VALIDATION',
      'This file is named .docx but is not a Word document.',
    );
  if ((format === 'markdown' || format === 'text') && (isPdf || isZip || bytes.includes(0))) {
    throw new CareerPilotError(
      'VALIDATION',
      'This file is named as text but contains binary data.',
    );
  }
  return format;
}

function decodeText(bytes: Uint8Array): string {
  let data = bytes;
  if (data[0] === 0xef && data[1] === 0xbb && data[2] === 0xbf) data = data.subarray(3);
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    throw new CareerPilotError(
      'VALIDATION',
      'The text file is not valid UTF-8. Save it as UTF-8 and try again.',
    );
  }
}

/** Reads a resume file the user chose, with size and type checks, and extracts its text. */
export async function extractResumeFile(path: string): Promise<ExtractedResume> {
  let real: string;
  try {
    real = realpathSync.native(path);
  } catch {
    throw new CareerPilotError('NOT_FOUND', `File not found: ${path}`);
  }
  const st = statSync(real);
  if (!st.isFile()) throw new CareerPilotError('VALIDATION', `Not a regular file: ${path}`);
  if (st.size > RESUME_MAX_BYTES) {
    throw new CareerPilotError(
      'VALIDATION',
      `The file is larger than ${RESUME_MAX_BYTES / 1024 / 1024} MB.`,
    );
  }
  if (st.size === 0) throw new CareerPilotError('VALIDATION', 'The file is empty.');
  const fd = openSync(real, constants.O_RDONLY);
  let bytes: Buffer;
  try {
    const size = fstatSync(fd).size;
    if (size > RESUME_MAX_BYTES) throw new CareerPilotError('VALIDATION', 'The file is too large.');
    bytes = Buffer.alloc(size);
    let total = 0;
    while (total < size) {
      const n = readSync(fd, bytes, total, size - total, null);
      if (n === 0) break;
      total += n;
    }
    bytes = bytes.subarray(0, total);
  } finally {
    closeSync(fd);
  }
  const fileName = basename(path);
  const format = detectResumeFormat(fileName, bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const base = { fileName, format, sizeBytes: bytes.length, sha256 };
  if (format === 'markdown' || format === 'text') {
    const text = decodeText(bytes).replace(/\r\n?/g, '\n');
    return {
      ...base,
      text,
      pageCount: null,
      quality: text.trim() ? 'ok' : 'unreadable',
      warnings: text.trim() ? [] : ['The file has no text.'],
    };
  }
  if (format === 'docx') {
    const { text, warnings } = extractDocx(bytes);
    const quality = text.replace(/\s/g, '').length < 40 ? 'unreadable' : 'ok';
    return {
      ...base,
      text,
      pageCount: null,
      quality,
      warnings:
        quality === 'unreadable'
          ? [
              ...warnings,
              'The document contains almost no text (it may be made of images or text boxes).',
            ]
          : warnings,
    };
  }
  const pdf = await extractPdf(bytes);
  return {
    ...base,
    text: pdf.text,
    pageCount: pdf.pageCount,
    quality: pdf.quality,
    warnings: pdf.warnings,
  };
}
