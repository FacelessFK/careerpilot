import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { buildMasterResume, documentBlocks, RLM, type ResumeDocument } from '@careerpilot/core';
import {
  HUMAN,
  JOB_EN,
  workspaceFixture,
} from '../../../core/src/test-support/workspace-fixture.js';
import { extractDocx } from '../documents/docx.js';
import { extractPdf } from '../documents/pdf.js';
import { dataPaths } from '../paths.js';
import { tempDir } from '../test-support/tmp.js';
import { renderDocx, scriptRuns } from './docx-writer.js';
import { exportVersion } from './export-document.js';
import { renderPdf, unsupportedStandardFontChars, visualRuns } from './pdf-writer.js';

function masters() {
  const f = workspaceFixture();
  const set = f.workspace.facts();
  return {
    f,
    en: buildMasterResume(set, 'en') as ResumeDocument,
    fa: buildMasterResume(set, 'fa') as ResumeDocument,
  };
}

const OPTS = { draft: false, title: 'Resume', createdAt: '2026-12-08T09:00:00.000Z' };

describe('DOCX', () => {
  it('writes an English document that the importer reads back', () => {
    const { en } = masters();
    const bytes = renderDocx(en, OPTS);
    const text = extractDocx(bytes).text;
    expect(text).toContain('Sara Ahmadi');
    expect(text).toContain('Senior Backend Developer — Digikala');
    expect(text).toContain('Cut API response time by 40% with Redis caching.');
    expect(renderDocx(en, OPTS)).toEqual(bytes); // reproducible
  });

  it('writes Persian as right-to-left paragraphs with Persian runs marked', () => {
    const { fa } = masters();
    const zip = unzipSync(renderDocx(fa, OPTS));
    const xml = strFromU8(zip['word/document.xml'] as Uint8Array);
    expect(xml).toContain('<w:bidi/>');
    expect(xml).toMatch(/<w:rPr><w:rtl\/><\/w:rPr><w:t xml:space="preserve">سوابق کاری<\/w:t>/);
    // English names inside Persian text stay left-to-right runs.
    expect(xml).toMatch(/<w:r><w:t xml:space="preserve">Redis\.<\/w:t><\/w:r>/);
    expect(strFromU8(zip['docProps/core.xml'] as Uint8Array)).toContain(
      '<dc:language>fa-IR</dc:language>',
    );
    expect(extractDocx(renderDocx(fa, OPTS)).text).toContain('کاهش ۴۰٪ زمان پاسخ API با کش Redis.');
  });

  it('marks drafts and escapes XML', () => {
    const { en } = masters();
    const doc = JSON.parse(JSON.stringify(en)) as ResumeDocument;
    if (doc.headline) doc.headline.text = 'R&D <lead> "quoted"';
    const xml = strFromU8(
      unzipSync(renderDocx(doc, { ...OPTS, draft: true }))['word/document.xml'] as Uint8Array,
    );
    expect(xml).toContain('R&amp;D &lt;lead&gt; &quot;quoted&quot;');
    expect(xml).toContain('DRAFT - not approved');
  });

  it('splits mixed text into script runs', () => {
    expect(scriptRuns('کار با Node.js و ۵ سال')).toEqual([
      { text: 'کار با ', rtl: true },
      { text: 'Node.js ', rtl: false },
      { text: 'و ۵ سال', rtl: true },
    ]);
  });
});

describe('PDF', () => {
  it('writes an English PDF whose text can be extracted', async () => {
    const { en } = masters();
    const pdf = await renderPdf(en, OPTS);
    const { text } = await extractPdf(pdf);
    expect(text).toContain('Sara Ahmadi');
    expect(text).toContain('Cut API response time by 40% with Redis caching.');
  });

  it('refuses characters the standard fonts cannot print, and Persian without the experimental flag', async () => {
    const { en, fa } = masters();
    expect(unsupportedStandardFontChars('Müller — “ok” €')).toEqual([]);
    expect(unsupportedStandardFontChars('سارا ✓')).toEqual(['س', 'ا', 'ر', '✓']);
    const doc = JSON.parse(JSON.stringify(en)) as ResumeDocument;
    doc.contact.fullName = 'سارا احمدی';
    await expect(renderPdf(doc, OPTS)).rejects.toThrow(/cannot print/);
    await expect(renderPdf(fa, OPTS)).rejects.toThrow(/not supported yet/);
  });

  it('orders mixed Persian and English runs for display (experimental)', () => {
    const runs = visualRuns('تسلط به TypeScript و ۵ سال');
    expect(runs.map((r) => r.text)).toEqual([' سال', '۵', ' و ', 'TypeScript', 'تسلط به ']);
    // The English word keeps its letter order and Persian digits are pre-reversed for fontkit.
    expect(runs.find((r) => !r.rtl && /[A-Z]/.test(r.text))?.text).toBe('TypeScript');
    expect(visualRuns('سال ۲۰۲۱').some((r) => r.text === '۱۲۰۲')).toBe(true);
  });

  it('keeps English list items apart in Persian lines and never draws direction marks', () => {
    const { fa, en } = masters();
    const contact = documentBlocks(fa, { draft: false }).find((b) => b.type === 'contact');
    expect(contact?.type === 'contact' && contact.text).toContain(`sara@example.com${RLM} | `);
    const enContact = documentBlocks(en, { draft: false }).find((b) => b.type === 'contact');
    expect(enContact?.type === 'contact' && enContact.text).not.toContain(RLM);
    // Email first (rightmost), then city: each item is its own run, in right-to-left order.
    const runs = visualRuns(`sara@example.com${RLM} | Tehran${RLM}، ایران`);
    expect(runs.map((r) => r.text).join('')).not.toContain(RLM);
    const order = runs.map((r) => r.text.trim()).filter((t) => /[a-z]/i.test(t));
    expect(order).toEqual(['Tehran', 'sara@example.com']);
  });

  const font = ['/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'].find((p) => existsSync(p));
  it.skipIf(!font)('renders an experimental Persian PDF with a Persian-capable font', async () => {
    const { fa } = masters();
    const pdf = await renderPdf(fa, { ...OPTS, persianFontPath: font ?? '' });
    expect(Buffer.from(pdf.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
    const { text } = await extractPdf(pdf);
    expect(text).toContain('Digikala');
  });
});

describe('exporting versions', () => {
  it('exports drafts with a notice and approved versions as final, and logs every export', async () => {
    const tmp = tempDir();
    try {
      const f = workspaceFixture();
      const paths = dataPaths(join(tmp.dir, 'data'));
      const { job } = f.workspace.addJob({ text: JOB_EN, source: 'pasted_text', company: 'PayCo' });
      const v = f.workspace.tailor(job.id, 'en').version;
      if (!v) throw new Error('no version');
      const draft = await exportVersion(f.workspace, paths, v.id, { format: 'md' });
      expect(draft.final).toBe(false);
      expect(draft.file).toMatch(/resume-payco-en-v1-draft\.md$/);
      expect(readFileSync(draft.file, 'utf8')).toContain('DRAFT - not approved');
      f.workspace.approve(v.id, v.contentHash, HUMAN);
      const final = await exportVersion(f.workspace, paths, v.id, { format: 'docx' });
      expect(final.final).toBe(true);
      expect(final.file).toMatch(/resume-payco-en-v1\.docx$/);
      expect(extractDocx(readFileSync(final.file)).text).not.toContain('DRAFT');
      const again = await exportVersion(f.workspace, paths, v.id, { format: 'docx' });
      expect(again.file).not.toBe(final.file); // never overwrites
      expect(f.workspace.history(v.id).filter((e) => e.action === 'exported')).toHaveLength(3);
      const fa = f.workspace.createMaster('fa').version;
      if (!fa) throw new Error('no fa version');
      await expect(exportVersion(f.workspace, paths, fa.id, { format: 'pdf' })).rejects.toThrow(
        /DOCX/,
      );
    } finally {
      tmp.cleanup();
    }
  });
});
