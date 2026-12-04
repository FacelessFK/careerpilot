import { CareerPilotError } from '@careerpilot/core';

export const PDF_LIMITS = { maxPages: 30 };

export interface PdfText {
  text: string;
  pageCount: number;
  quality: 'ok' | 'partial' | 'unreadable';
  warnings: string[];
}

interface TextItemLike {
  str?: string;
  hasEOL?: boolean;
}

/**
 * Text extraction from text-based PDFs with pdf.js (pure JavaScript). Fonts are not loaded,
 * no scripts, forms or links are acted on, and nothing is fetched. Scanned (image-only)
 * PDFs have no text layer; they are reported as unreadable instead of guessed.
 */
export async function extractPdf(bytes: Uint8Array): Promise<PdfText> {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({
    data: new Uint8Array(bytes),
    disableFontFace: true,
    useSystemFonts: false,
    disableAutoFetch: true,
    disableStream: true,
    enableXfa: false,
    isOffscreenCanvasSupported: false,
    useWorkerFetch: false,
    stopAtErrors: false,
    verbosity: 0,
  });
  let doc;
  try {
    doc = await task.promise;
  } catch (error) {
    const name = error instanceof Error ? error.name : '';
    if (name === 'PasswordException') {
      throw new CareerPilotError(
        'VALIDATION',
        'This PDF is password-protected. Export an unprotected copy and import that.',
      );
    }
    throw new CareerPilotError('VALIDATION', 'This PDF could not be opened; it may be damaged.');
  }
  try {
    const warnings: string[] = [];
    const pageCount = doc.numPages;
    const pages = Math.min(pageCount, PDF_LIMITS.maxPages);
    if (pageCount > pages)
      warnings.push(`Only the first ${pages} of ${pageCount} pages were read.`);
    const out: string[] = [];
    for (let i = 1; i <= pages; i++) {
      const page = await doc.getPage(i);
      const content = await page.getTextContent();
      let line = '';
      for (const raw of content.items as TextItemLike[]) {
        line += raw.str ?? '';
        if (raw.hasEOL) {
          out.push(line);
          line = '';
        }
      }
      if (line) out.push(line);
      out.push('');
      page.cleanup();
    }
    // NFKC maps Arabic presentation forms (used by many PDF producers for Persian) to letters.
    const text = out
      .join('\n')
      .normalize('NFKC')
      .replace(/[ \t]+/g, ' ')
      .trim();
    const visible = text.replace(/\s/g, '');
    const odd = (visible.match(/[�-]/g) ?? []).length;
    let quality: PdfText['quality'] = 'ok';
    if (visible.length < 40 * pages) {
      quality = 'unreadable';
      warnings.push(
        'Almost no text could be extracted. This looks like a scanned or image-only PDF; CareerPilot does not run OCR. Import a DOCX or Markdown version instead.',
      );
    } else if (odd / visible.length > 0.05) {
      quality = 'unreadable';
      warnings.push(
        'The PDF uses a font encoding whose text cannot be extracted reliably. Import a DOCX or Markdown version instead.',
      );
    }
    const persian = (visible.match(/[؀-ۿ]/g) ?? []).length;
    if (quality === 'ok' && persian / Math.max(1, visible.length) > 0.2) {
      quality = 'partial';
      warnings.push(
        'Persian text extracted from PDF files can come out with letters or words in the wrong order. Check every proposed item carefully, or import the DOCX version for reliable Persian text.',
      );
    }
    return { text, pageCount, quality, warnings };
  } finally {
    await task.destroy();
  }
}
