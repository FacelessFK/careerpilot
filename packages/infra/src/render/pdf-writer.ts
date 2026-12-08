import PDFDocument from 'pdfkit';
import bidiImport from 'bidi-js';
import {
  CareerPilotError,
  documentBlocks,
  type Block,
  type RenderOptions,
  type WorkspaceContent,
} from '@careerpilot/core';

/**
 * PDF export with pdfkit (pure JavaScript).
 *
 * English PDFs use the PDF standard fonts (Helvetica), so nothing is embedded and no font file
 * is needed. Those fonts only cover Western European characters (WinAnsi); text outside that set
 * is refused with a clear message instead of being printed as wrong glyphs.
 *
 * Persian PDF is an experimental spike (docs/spikes/PERSIAN_PDF.md): it needs a TrueType font with
 * Persian glyphs, shapes letters with fontkit and reorders mixed-direction lines with the Unicode
 * Bidirectional Algorithm (bidi-js). DOCX remains the supported Persian format.
 */
export interface PdfOptions extends RenderOptions {
  title: string;
  /** Fixed creation date stored in the PDF, so the same version gives the same metadata. */
  createdAt: string;
  /** Persian only (experimental): path of a .ttf/.otf font with Persian glyphs. */
  persianFontPath?: string;
}

const WIN_ANSI_EXTRA = new Set('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ');

/** Characters the PDF standard fonts cannot print. */
export function unsupportedStandardFontChars(text: string): string[] {
  const bad = new Set<string>();
  for (const ch of text) {
    const c = ch.codePointAt(0) ?? 0;
    if (c === 10 || (c >= 32 && c <= 126) || (c >= 160 && c <= 255) || WIN_ANSI_EXTRA.has(ch)) {
      continue;
    }
    bad.add(ch);
  }
  return [...bad];
}

function collect(doc: PDFKit.PDFDocument): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);
  });
}

function newDocument(options: PdfOptions, lang: string): PDFKit.PDFDocument {
  const created = new Date(options.createdAt);
  return new PDFDocument({
    size: 'A4',
    margins: { top: 50, bottom: 50, left: 54, right: 54 },
    lang,
    displayTitle: true,
    info: {
      Title: options.title,
      Creator: 'CareerPilot',
      Producer: 'CareerPilot (pdfkit)',
      CreationDate: created,
      ModDate: created,
    },
  });
}

const GRAY = '#555555';
const RED = '#C00000';

/** English PDF. */
export async function renderPdf(
  content: WorkspaceContent,
  options: PdfOptions,
): Promise<Uint8Array> {
  if (content.direction === 'rtl') {
    if (!options.persianFontPath) {
      throw new CareerPilotError(
        'VALIDATION',
        'Persian PDF is not supported yet. Export Persian as DOCX (supported) or try the experimental PDF with --experimental-persian-pdf --font <file.ttf>.',
      );
    }
    return renderPersianPdfExperimental(content, options);
  }
  const blocks = documentBlocks(content, options);
  const bad = unsupportedStandardFontChars(
    blocks.map((b) => (b.type === 'entry' ? `${b.title}\n${b.meta}` : b.text)).join('\n'),
  );
  if (bad.length) {
    throw new CareerPilotError(
      'VALIDATION',
      `The English PDF fonts cannot print these characters: ${bad.slice(0, 10).join(' ')}. Export as DOCX or Markdown instead, or change the text.`,
    );
  }
  const doc = newDocument(options, 'en-US');
  const done = collect(doc);
  const left = doc.page.margins.left;
  const width = doc.page.width - left - doc.page.margins.right;
  for (const b of blocks) drawEnglishBlock(doc, b, left, width);
  doc.end();
  return done;
}

function drawEnglishBlock(doc: PDFKit.PDFDocument, b: Block, left: number, width: number): void {
  switch (b.type) {
    case 'notice':
      doc
        .font('Helvetica-Bold')
        .fontSize(10)
        .fillColor(RED)
        .text(b.text, left, undefined, { width });
      doc.fillColor('black').moveDown(0.5);
      break;
    case 'name':
      doc
        .font('Helvetica-Bold')
        .fontSize(20)
        .fillColor('black')
        .text(b.text, left, undefined, { width });
      break;
    case 'headline':
      doc.font('Helvetica').fontSize(12).text(b.text, left, undefined, { width });
      break;
    case 'contact':
      doc.font('Helvetica').fontSize(9).fillColor(GRAY).text(b.text, left, undefined, { width });
      doc.fillColor('black').moveDown(0.6);
      break;
    case 'heading': {
      doc.moveDown(0.6);
      doc
        .font('Helvetica-Bold')
        .fontSize(11.5)
        .text(b.text.toUpperCase(), left, undefined, { width });
      const y = doc.y + 1;
      doc
        .moveTo(left, y)
        .lineTo(left + width, y)
        .lineWidth(0.6)
        .strokeColor('#808080')
        .stroke();
      doc.moveDown(0.4);
      break;
    }
    case 'entry':
      doc.moveDown(0.25);
      doc.font('Helvetica-Bold').fontSize(10.5).text(b.title, left, undefined, { width });
      if (b.meta) {
        doc
          .font('Helvetica-Oblique')
          .fontSize(9)
          .fillColor(GRAY)
          .text(b.meta, left, undefined, { width });
        doc.fillColor('black');
      }
      break;
    case 'bullet': {
      doc.font('Helvetica').fontSize(10);
      const y = doc.y;
      doc.text('•', left + 4, y, { width: 10, lineBreak: false });
      doc.text(b.text, left + 16, y, { width: width - 16 });
      doc.moveDown(0.15);
      break;
    }
    case 'paragraph':
      doc
        .font('Helvetica')
        .fontSize(10)
        .text(b.text || ' ', left, undefined, { width });
      doc.moveDown(0.3);
      break;
  }
}

// ---- Persian (experimental) ------------------------------------------------------------------

const ARABIC = /[؀-ۿ]/;
/** Left-to-right, right-to-left and Arabic letter marks. */
const BIDI_MARKS = /[\u200E\u200F\u061C]/g;
interface BidiEngine {
  getEmbeddingLevels(text: string, direction?: 'ltr' | 'rtl'): { levels: Uint8Array };
}
/**
 * bidi-js is CommonJS and its typings declare an ES default export, so how the default import
 * resolves depends on the module setting. Accept both shapes at runtime.
 */
const bidiModule = bidiImport as unknown as (() => BidiEngine) | { default: () => BidiEngine };
const bidiFactory: () => BidiEngine =
  typeof bidiModule === 'function' ? bidiModule : bidiModule.default;
let bidi: BidiEngine | null = null;

/**
 * Orders the runs of one line for display (Unicode Bidirectional Algorithm, rule L2) with an
 * RTL base direction. fontkit already reverses and mirrors runs it identifies as Arabic script,
 * so right-to-left runs are passed in logical order, and Persian digits inside left-to-right
 * runs are pre-reversed to undo fontkit's reversal.
 */
export function visualRuns(line: string): { text: string; rtl: boolean }[] {
  bidi ??= bidiFactory();
  const { levels } = bidi.getEmbeddingLevels(line, 'rtl');
  const runs: { text: string; level: number }[] = [];
  let start = 0;
  for (let i = 1; i <= line.length; i++) {
    if (i === line.length || levels[i] !== levels[start]) {
      runs.push({ text: line.slice(start, i), level: levels[start] ?? 1 });
      start = i;
    }
  }
  const max = Math.max(1, ...runs.map((r) => r.level));
  for (let level = max; level >= 1; level--) {
    let i = 0;
    while (i < runs.length) {
      if ((runs[i]?.level ?? 0) >= level) {
        let j = i;
        while (j < runs.length && (runs[j]?.level ?? 0) >= level) j++;
        runs.splice(i, j - i, ...runs.slice(i, j).reverse());
        i = j;
      } else i++;
    }
  }
  const out: { text: string; rtl: boolean }[] = [];
  for (const run of runs) {
    // Directional marks only steer the ordering above; they are not drawn.
    const r = { ...run, text: run.text.replace(BIDI_MARKS, '') };
    if (!r.text) continue;
    if (r.level % 2 === 1) {
      out.push({ text: r.text, rtl: true });
      continue;
    }
    for (const part of r.text.match(/[؀-ۿ]+|[^؀-ۿ]+/g) ?? []) {
      out.push({
        text: ARABIC.test(part) ? Array.from(part).reverse().join('') : part,
        rtl: false,
      });
    }
  }
  return out;
}

const MIRROR: Record<string, string> = {
  '(': ')',
  ')': '(',
  '[': ']',
  ']': '[',
  '{': '}',
  '}': '{',
  '<': '>',
  '>': '<',
  '«': '»',
  '»': '«',
};

/** Width as drawn: word by word, the way the Persian renderer places text. */
function measure(doc: PDFKit.PDFDocument, text: string): number {
  return text
    .replace(BIDI_MARKS, '')
    .split(/( +)/)
    .filter(Boolean)
    .reduce((sum, part) => sum + doc.widthOfString(part), 0);
}

function wrapLogical(doc: PDFKit.PDFDocument, text: string, width: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (line && measure(doc, candidate) > width) {
      lines.push(line);
      line = w;
    } else line = candidate;
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

async function renderPersianPdfExperimental(
  content: WorkspaceContent,
  options: PdfOptions,
): Promise<Uint8Array> {
  const doc = newDocument(options, 'fa-IR');
  try {
    doc.registerFont('fa', options.persianFontPath ?? '');
    doc.font('fa');
  } catch (error) {
    throw new CareerPilotError(
      'VALIDATION',
      `Could not load the font ${options.persianFontPath ?? ''}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const done = collect(doc);
  const left = doc.page.margins.left;
  const right = doc.page.width - doc.page.margins.right;
  const bottom = doc.page.height - doc.page.margins.bottom;
  let y = doc.page.margins.top;
  const draw = (text: string, size: number, color: string, indent = 0, gapAfter = 2) => {
    doc.font('fa').fontSize(size).fillColor(color);
    const lineHeight = size * 1.6;
    for (const line of wrapLogical(doc, text, right - left - indent)) {
      if (y + lineHeight > bottom) {
        doc.addPage();
        y = doc.page.margins.top;
      }
      // Each word is drawn on its own: fontkit shapes and orders the letters of one word, and
      // CareerPilot places words and runs in visual order (pdfkit would lay words out left to right).
      const tokens = visualRuns(line).flatMap((r) => {
        const parts = r.text.split(/( +)/).filter(Boolean);
        // fontkit mirrors brackets only inside Arabic-script text; mirror lone ones here.
        return r.rtl
          ? parts.reverse().map((p) =>
              ARABIC.test(p)
                ? p
                : Array.from(p)
                    .map((c) => MIRROR[c] ?? c)
                    .join(''),
            )
          : parts;
      });
      const widths = tokens.map((t) => doc.widthOfString(t));
      let x = right - indent - widths.reduce((a, b) => a + b, 0);
      tokens.forEach((t, i) => {
        if (t.trim()) doc.text(t, x, y, { lineBreak: false });
        x += widths[i] ?? 0;
      });
      y += lineHeight;
    }
    y += gapAfter;
  };
  for (const b of documentBlocks(content, options)) {
    switch (b.type) {
      case 'notice':
        draw(b.text, 10, RED, 0, 6);
        break;
      case 'name':
        draw(b.text, 18, 'black');
        break;
      case 'headline':
        draw(b.text, 12, 'black');
        break;
      case 'contact':
        draw(b.text, 9, GRAY, 0, 8);
        break;
      case 'heading':
        y += 6;
        draw(b.text, 12, 'black', 0, 0);
        doc.moveTo(left, y).lineTo(right, y).lineWidth(0.6).strokeColor('#808080').stroke();
        y += 4;
        break;
      case 'entry':
        y += 3;
        draw(b.title, 10.5, 'black', 0, 0);
        if (b.meta) draw(b.meta, 9, GRAY);
        break;
      case 'bullet': {
        const top = y;
        draw(b.text, 10, 'black', 14);
        doc
          .font('fa')
          .fontSize(10)
          .fillColor('black')
          .text('•', right - 8, top, { lineBreak: false });
        break;
      }
      case 'paragraph':
        draw(b.text || ' ', 10, 'black', 0, 4);
        break;
    }
  }
  doc.end();
  return done;
}
