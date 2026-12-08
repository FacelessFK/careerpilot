import { strToU8, zipSync } from 'fflate';
import {
  documentBlocks,
  type Block,
  type RenderOptions,
  type WorkspaceContent,
} from '@careerpilot/core';

/**
 * Writes a resume or cover letter as a DOCX (Office Open XML) file, without any third-party
 * document library. Persian documents get right-to-left paragraphs and sections (`w:bidi`), and
 * every run of Persian text is marked as a complex-script run (`w:rtl`) with a Persian language
 * tag, while English words and numbers inside Persian text stay left-to-right runs. Word,
 * LibreOffice and Google Docs lay this out with their own bidi algorithm.
 */
export interface DocxOptions extends RenderOptions {
  /** Title and author stored in the document properties. */
  title: string;
  /** Fixed timestamp for the document properties, so the same version gives the same file. */
  createdAt: string;
  /** Font for Latin text. */
  latinFont?: string;
  /** Font for Persian text (complex script). Tahoma ships with Windows and macOS. */
  persianFont?: string;
}

export function xmlEscape(text: string): string {
  return (
    text
      // Characters that are not allowed in XML 1.0 are dropped.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
  );
}

const ARABIC_SCRIPT = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const STRONG_LATIN = /[A-Za-z0-9\u00C0-\u024F]/;

/**
 * Splits text into runs of Persian script and other text. Neutral characters (spaces,
 * punctuation) stay with the run before them, except at the start.
 */
export function scriptRuns(text: string): { text: string; rtl: boolean }[] {
  const runs: { text: string; rtl: boolean }[] = [];
  for (const ch of text) {
    const rtl = ARABIC_SCRIPT.test(ch) ? true : STRONG_LATIN.test(ch) ? false : null;
    const last = runs.at(-1);
    if (!last) runs.push({ text: ch, rtl: rtl ?? false });
    else if (rtl === null || rtl === last.rtl) last.text += ch;
    else runs.push({ text: ch, rtl });
  }
  // A leading neutral run takes the direction of what follows.
  const [first, second] = runs;
  if (first && second && !ARABIC_SCRIPT.test(first.text) && !STRONG_LATIN.test(first.text)) {
    second.text = first.text + second.text;
    runs.shift();
  }
  return runs;
}

function run(text: string, rtlDoc: boolean, extra = ''): string {
  if (!rtlDoc)
    return `<w:r>${extra ? `<w:rPr>${extra}</w:rPr>` : ''}<w:t xml:space="preserve">${xmlEscape(text)}</w:t></w:r>`;
  return scriptRuns(text)
    .map((r) => {
      const props = `${extra}${r.rtl ? '<w:rtl/>' : ''}`;
      return `<w:r>${props ? `<w:rPr>${props}</w:rPr>` : ''}<w:t xml:space="preserve">${xmlEscape(r.text)}</w:t></w:r>`;
    })
    .join('');
}

function paragraph(style: string, body: string, rtl: boolean, pPrExtra = ''): string {
  return `<w:p><w:pPr><w:pStyle w:val="${style}"/>${rtl ? '<w:bidi/>' : ''}${pPrExtra}</w:pPr>${body}</w:p>`;
}

function blockXml(b: Block, rtl: boolean): string {
  switch (b.type) {
    case 'notice':
      return paragraph('Notice', run(b.text, rtl), rtl);
    case 'name':
      return paragraph('CpName', run(b.text, rtl), rtl);
    case 'headline':
      return paragraph('CpHeadline', run(b.text, rtl), rtl);
    case 'contact':
      return paragraph('CpContact', run(b.text, rtl), rtl);
    case 'heading':
      return paragraph('Heading1', run(b.text, rtl), rtl);
    case 'entry':
      return (
        paragraph('CpEntry', run(b.title, rtl), rtl) +
        (b.meta ? paragraph('CpMeta', run(b.meta, rtl), rtl) : '')
      );
    case 'bullet':
      return paragraph('CpBullet', run('• ', rtl) + run(b.text, rtl), rtl);
    case 'paragraph':
      return paragraph('Normal', run(b.text, rtl), rtl);
  }
}

function stylesXml(latin: string, persian: string, rtl: boolean): string {
  const lang = `<w:lang w:val="en-US" w:bidi="fa-IR"/>`;
  const style = (id: string, name: string, ppr: string, rpr: string) =>
    `<w:style w:type="paragraph" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/><w:qFormat/><w:pPr>${ppr}</w:pPr><w:rPr>${rpr}</w:rPr></w:style>`;
  // In right-to-left paragraphs Word and LibreOffice apply w:left to the leading (right) edge.
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${xmlEscape(latin)}" w:hAnsi="${xmlEscape(latin)}" w:eastAsia="${xmlEscape(latin)}" w:cs="${xmlEscape(persian)}"/><w:sz w:val="21"/><w:szCs w:val="21"/>${lang}</w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr><w:spacing w:after="80" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/>${rtl ? '<w:pPr><w:bidi/></w:pPr>' : ''}</w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="240" w:after="80"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="808080"/></w:pBdr><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:bCs/><w:caps/><w:sz w:val="24"/><w:szCs w:val="24"/></w:rPr></w:style>
${style('CpName', 'CareerPilot Name', '<w:spacing w:after="40"/>', '<w:b/><w:bCs/><w:sz w:val="36"/><w:szCs w:val="36"/>')}
${style('CpHeadline', 'CareerPilot Headline', '<w:spacing w:after="40"/>', '<w:sz w:val="24"/><w:szCs w:val="24"/>')}
${style('CpContact', 'CareerPilot Contact', '<w:spacing w:after="160"/>', '<w:color w:val="555555"/><w:sz w:val="18"/><w:szCs w:val="18"/>')}
${style('CpEntry', 'CareerPilot Entry', '<w:keepNext/><w:spacing w:before="120" w:after="0"/>', '<w:b/><w:bCs/>')}
${style('CpMeta', 'CareerPilot Entry Details', '<w:keepNext/><w:spacing w:after="60"/>', '<w:i/><w:iCs/><w:color w:val="555555"/><w:sz w:val="18"/><w:szCs w:val="18"/>')}
${style('CpBullet', 'CareerPilot Bullet', '<w:spacing w:after="40"/><w:ind w:left="360" w:hanging="200"/>', '')}
${style('Notice', 'CareerPilot Notice', '<w:pBdr><w:top w:val="single" w:sz="8" w:space="1" w:color="C00000"/><w:bottom w:val="single" w:sz="8" w:space="1" w:color="C00000"/></w:pBdr>', '<w:b/><w:bCs/><w:color w:val="C00000"/>')}
</w:styles>`;
}

/** Builds the DOCX bytes. Identical input gives identical bytes. */
export function renderDocx(doc: WorkspaceContent, options: DocxOptions): Uint8Array {
  const rtl = doc.direction === 'rtl';
  const latin = options.latinFont ?? 'Calibri';
  const persian = options.persianFont ?? 'Tahoma';
  const body = documentBlocks(doc, options)
    .map((b) => blockXml(b, rtl))
    .join('\n');
  const sect = `<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1000" w:right="1000" w:bottom="1000" w:left="1000" w:header="600" w:footer="600" w:gutter="0"/>${rtl ? '<w:bidi/>' : ''}</w:sectPr>`;
  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
${body}
${sect}</w:body></w:document>`;
  const lang = doc.locale === 'fa' ? 'fa-IR' : 'en-US';
  const core = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xmlEscape(options.title)}</dc:title><dc:creator>${xmlEscape(doc.contact.fullName)}</dc:creator><dc:language>${lang}</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">${xmlEscape(options.createdAt)}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${xmlEscape(options.createdAt)}</dcterms:modified></cp:coreProperties>`;
  const app = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>CareerPilot</Application></Properties>`;
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/><Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/></Types>`),
    '_rels/.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/><Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/></Relationships>`),
    'word/_rels/document.xml.rels': strToU8(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`),
    'word/document.xml': strToU8(documentXml),
    'word/styles.xml': strToU8(stylesXml(latin, persian, rtl)),
    'docProps/core.xml': strToU8(core),
    'docProps/app.xml': strToU8(app),
  };
  // A fixed modification time keeps the zip byte-for-byte reproducible.
  const mtime = new Date('2026-01-01T00:00:00Z');
  return zipSync(Object.fromEntries(Object.entries(files).map(([k, v]) => [k, [v, { mtime }]])), {
    level: 6,
  });
}
