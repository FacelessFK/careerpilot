import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { tempDir } from '../test-support/tmp.js';
import { documentXmlToText, extractDocx } from './docx.js';
import { detectResumeFormat, extractResumeFile } from './import.js';

let tmp: { dir: string; cleanup: () => void };
beforeEach(() => (tmp = tempDir()));
afterEach(() => tmp.cleanup());

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const para = (text: string, style?: string, list = false) =>
  `<w:p>${style || list ? `<w:pPr>${style ? `<w:pStyle w:val="${style}"/>` : ''}${list ? '<w:numPr><w:ilvl w:val="0"/></w:numPr>' : ''}</w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

export function docx(paragraphs: string, extra: Record<string, Uint8Array> = {}): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8('<Types/>'),
    'word/document.xml': strToU8(
      `<?xml version="1.0"?><w:document ${W}><w:body>${paragraphs}</w:body></w:document>`,
    ),
    ...extra,
  });
}

/** Builds a minimal valid PDF with one text line per page (Helvetica, standard encoding). */
export function pdf(pages: string[][]): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body);
  add('<< /Type /Catalog /Pages 2 0 R >>');
  const kids = pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ');
  add(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`);
  add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  pages.forEach((lines, i) => {
    const stream = lines.length
      ? `BT /F1 12 Tf 72 720 Td 14 TL ${lines.map((l) => `(${l.replace(/[()\\]/g, '\\$&')}) Tj T*`).join(' ')} ET`
      : '';
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
    );
    add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  });
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

describe('DOCX', () => {
  it('extracts headings, lists, paragraphs and Persian text', () => {
    const bytes = docx(
      para('Sara Ahmadi', 'Title') +
        para('Experience', 'Heading1') +
        para('Built APIs &amp; tools', undefined, true) +
        para('سوابق کاری', 'Heading2') +
        para('برنامه‌نویس'),
    );
    const { text } = extractDocx(bytes);
    expect(text.split('\n')).toEqual([
      '# Sara Ahmadi',
      '# Experience',
      '- Built APIs & tools',
      '## سوابق کاری',
      'برنامه‌نویس',
    ]);
  });

  it('stops decompression at the size limit (zip bomb)', () => {
    const huge = new Uint8Array(20 * 1024 * 1024).fill(0x41);
    const bomb = zipSync({ 'word/document.xml': huge }, { level: 9 });
    expect(bomb.length).toBeLessThan(200_000);
    expect(() => extractDocx(bomb)).toThrow(/size limit|too large/);
  });

  it('refuses archives with too many entries, missing document part, DOCTYPE or garbage', () => {
    const many: Record<string, Uint8Array> = {};
    for (let i = 0; i < 2100; i++) many[`x/${i}.xml`] = strToU8('x');
    expect(() => extractDocx(docx(para('a'), many))).toThrow(/more than/);
    expect(() => extractDocx(zipSync({ 'a.txt': strToU8('x') }))).toThrow(/not a Word/);
    expect(() =>
      documentXmlToText('<!DOCTYPE x [<!ENTITY e SYSTEM "file:///etc/passwd">]><w:body/>'),
    ).toThrow(/declarations/);
    expect(() => extractDocx(new Uint8Array([0x50, 0x4b, 3, 4, 1, 2, 3]))).toThrow();
  });
});

describe('resume files', () => {
  it('checks file types against their content', () => {
    expect(() => detectResumeFormat('cv.pdf', strToU8('hello'))).toThrow(/not a PDF/);
    expect(() => detectResumeFormat('cv.docx', strToU8('hello'))).toThrow(/not a Word/);
    expect(() =>
      detectResumeFormat('cv.md', new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d])),
    ).toThrow(/binary/);
    expect(() => detectResumeFormat('cv.doc', strToU8('x'))).toThrow(/not supported/);
    expect(() => detectResumeFormat('cv.exe', strToU8('x'))).toThrow(/Supported/);
    expect(detectResumeFormat('cv.MD', strToU8('# x'))).toBe('markdown');
  });

  it('imports Markdown (UTF-8 with BOM) and refuses invalid UTF-8', async () => {
    const p = join(tmp.dir, 'رزومه cv.md');
    writeFileSync(
      p,
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('# سارا\r\nline', 'utf8')]),
    );
    const r = await extractResumeFile(p);
    expect(r).toMatchObject({
      format: 'markdown',
      quality: 'ok',
      text: '# سارا\nline',
      fileName: 'رزومه cv.md',
    });
    expect(r.sha256).toMatch(/^[0-9a-f]{64}$/);
    const bad = join(tmp.dir, 'bad.txt');
    writeFileSync(bad, Buffer.from([0xff, 0xfe, 0x41]));
    await expect(extractResumeFile(bad)).rejects.toThrow(/UTF-8/);
  });

  it('refuses oversized and empty files', async () => {
    const big = join(tmp.dir, 'big.md');
    writeFileSync(big, Buffer.alloc(10 * 1024 * 1024 + 1, 0x41));
    await expect(extractResumeFile(big)).rejects.toThrow(/larger than/);
    const empty = join(tmp.dir, 'empty.md');
    writeFileSync(empty, '');
    await expect(extractResumeFile(empty)).rejects.toThrow(/empty/);
  });

  it('imports a DOCX resume', async () => {
    const p = join(tmp.dir, 'cv.docx');
    writeFileSync(
      p,
      docx(
        para('Sara Ahmadi', 'Title') +
          para('Skills', 'Heading1') +
          para('TypeScript, Go, PostgreSQL, Docker and Kubernetes'),
      ),
    );
    const r = await extractResumeFile(p);
    expect(r.format).toBe('docx');
    expect(r.quality).toBe('ok');
    expect(r.text).toContain('# Skills');
  });

  it('extracts text from a text-based PDF', async () => {
    const p = join(tmp.dir, 'cv.pdf');
    writeFileSync(
      p,
      pdf([
        [
          'Sara Ahmadi',
          'Senior Backend Developer at Digikala',
          'Skills: TypeScript, Go, PostgreSQL, Docker',
        ],
      ]),
    );
    const r = await extractResumeFile(p);
    expect(r).toMatchObject({ format: 'pdf', pageCount: 1, quality: 'ok' });
    expect(r.text).toContain('Senior Backend Developer at Digikala');
    expect(r.text).toContain('Skills: TypeScript, Go, PostgreSQL, Docker');
  });

  it('reports scanned (image-only) PDFs as unreadable instead of guessing', async () => {
    const p = join(tmp.dir, 'scan.pdf');
    writeFileSync(p, pdf([[], []]));
    const r = await extractResumeFile(p);
    expect(r.quality).toBe('unreadable');
    expect(r.warnings.join(' ')).toMatch(/scanned or image-only/);
  });

  it('reports damaged PDFs clearly', async () => {
    const p = join(tmp.dir, 'broken.pdf');
    writeFileSync(p, '%PDF-1.4\ngarbage');
    await expect(extractResumeFile(p)).rejects.toThrow(/could not be opened|damaged/);
  });
});
