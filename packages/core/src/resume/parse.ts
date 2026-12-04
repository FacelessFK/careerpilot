import type { EvidenceProposal } from '../evidence/service.js';
import type { ProfileUpdate } from '../evidence/model.js';
import { normalizeDigits } from '../i18n.js';
import { SKILL_CATALOG, resolveSkill } from '../skills.js';

/**
 * Resume text parsing. Input is plain text extracted from a Markdown, DOCX or PDF resume (the
 * infra layer does the extraction). Output is a list of proposals with line references. The
 * parser only proposes what it can point to in the text; anything uncertain (for example a
 * Jalali date) is left for the user to fill in during review, never guessed.
 */
export const RESUME_SECTIONS = [
  'contact',
  'summary',
  'experience',
  'education',
  'skills',
  'projects',
  'languages',
  'other',
] as const;
export type ResumeSection = (typeof RESUME_SECTIONS)[number];

const SECTION_NAMES: Record<Exclude<ResumeSection, 'contact' | 'other'>, RegExp> = {
  summary:
    /^(summary|professional summary|profile|about( me)?|objective|خلاصه|درباره( من)?|معرفی|خلاصه سوابق|هدف شغلی)$/i,
  experience:
    /^((work|professional|employment) )?(experience|history|experiences)$|^employment$|^work history$|^سوابق (کاری|شغلی)$|^تجربه( های| ‌های|‌های)? کاری$|^تجربیات( کاری)?$|^سابقه (کار|کاری)$/i,
  education:
    /^(education|academic background|academic history|تحصیلات|سوابق تحصیلی|تحصیلات دانشگاهی)$/i,
  skills:
    /^((technical|core|key) )?(skills|technologies|tech stack|competencies)$|^مهارت( ها| ‌ها|‌ها|ها)?( فنی)?$|^توانایی( ها| ‌ها|‌ها|ها)$/i,
  projects: /^((personal|selected|key) )?projects$|^پروژه( ها| ‌ها|‌ها|ها)$/i,
  languages:
    /^(languages|language skills|زبان( ها| ‌ها|‌ها|ها)?( خارجی)?|مهارت( های| ‌های|‌های) زبانی)$/i,
};

export interface ResumeLine {
  number: number;
  text: string;
  heading: boolean;
}

export interface ResumeSectionSpan {
  section: ResumeSection;
  heading: string | null;
  startLine: number;
  endLine: number;
}

export interface ParsedResume {
  /** Dominant script: fa when most letters are Persian/Arabic script. */
  locale: 'en' | 'fa';
  persianShare: number;
  sections: ResumeSectionSpan[];
  proposals: EvidenceProposal[];
  warnings: string[];
}

export interface ResumeSource {
  importId: string;
  fileName: string;
  /** Hash of the file bytes, so re-importing the same file updates instead of duplicating. */
  contentHash: string;
}

const PERSIAN_LETTER = /[\u0600-\u06FF]/g;
const LATIN_LETTER = /[A-Za-z]/g;

function cleanHeading(text: string): string {
  return normalizeDigits(text)
    .replace(/^#+\s*/, '')
    .replace(/[*_:：]+/g, '')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function sectionOf(text: string): ResumeSection | null {
  const t = cleanHeading(text);
  if (!t || t.length > 40) return null;
  for (const [section, re] of Object.entries(SECTION_NAMES)) {
    if (re.test(t)) return section as ResumeSection;
  }
  return null;
}

export function splitLines(text: string): ResumeLine[] {
  return text.split(/\r?\n/).map((raw, i) => {
    const t = raw.replace(/\t/g, ' ').trim();
    return { number: i + 1, text: t, heading: /^#{1,6}\s/.test(t) };
  });
}

export function detectSections(lines: ResumeLine[]): ResumeSectionSpan[] {
  const spans: ResumeSectionSpan[] = [];
  let current: ResumeSectionSpan = {
    section: 'contact',
    heading: null,
    startLine: 1,
    endLine: lines.length,
  };
  for (const line of lines) {
    const looksLikeHeading =
      line.heading || (line.text.length <= 40 && !/[.,،؛;]$/.test(line.text));
    const section = looksLikeHeading ? sectionOf(line.text) : null;
    if (section) {
      current.endLine = line.number - 1;
      spans.push(current);
      current = {
        section,
        heading: cleanHeading(line.text),
        startLine: line.number + 1,
        endLine: lines.length,
      };
    }
  }
  spans.push(current);
  return spans.filter((s) => s.endLine >= s.startLine);
}

// ---- dates -------------------------------------------------------------------------------

const EN_MONTHS = [
  'jan',
  'feb',
  'mar',
  'apr',
  'may',
  'jun',
  'jul',
  'aug',
  'sep',
  'oct',
  'nov',
  'dec',
];
const FA_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];
const PRESENT =
  /^(present|now|current|currently|today|ongoing|اکنون|تاکنون|تا کنون|حال|حال حاضر|هم ?اکنون|ادامه دارد)$/i;

const MONTH_WORD = `(?:${EN_MONTHS.map((m) => m + '[a-z]*\\.?').join('|')}|${FA_MONTHS.join('|')})`;
const DATE_TOKEN = `(?:${MONTH_WORD}\\s+\\d{4}|\\d{1,2}[/.]\\d{4}|\\d{4}[-/.]\\d{1,2}|\\d{4})`;
const PRESENT_TOKEN =
  '(?:present|now|current(?:ly)?|today|ongoing|اکنون|تاکنون|تا کنون|حال حاضر|حال|هم ?اکنون|ادامه دارد)';
const RANGE = new RegExp(
  `(${DATE_TOKEN})\\s*(?:-|–|—|~|to|until|تا)\\s*(${DATE_TOKEN}|${PRESENT_TOKEN})`,
  'iu',
);

export interface ParsedDateRange {
  start: string | null;
  end: string | null;
  current: boolean;
  /** True when the dates use the Jalali calendar (not converted; the user enters them). */
  jalali: boolean;
  text: string;
}

function parseDateToken(token: string): { date: string | null; jalali: boolean } {
  const t = token.trim().toLowerCase();
  const year = /(\d{4})/.exec(t)?.[1];
  if (!year) return { date: null, jalali: false };
  const y = Number(year);
  const jalali = y >= 1300 && y < 1500;
  if (jalali) return { date: null, jalali: true };
  if (y < 1950 || y > 2100) return { date: null, jalali: false };
  const faMonth = FA_MONTHS.findIndex((m) => t.includes(m));
  if (faMonth >= 0) return { date: null, jalali: true };
  const enMonth = EN_MONTHS.findIndex((m) => new RegExp(`\\b${m}`).test(t));
  let month: number | null = enMonth >= 0 ? enMonth + 1 : null;
  const mmYYYY = /^(\d{1,2})[/.](\d{4})$/.exec(t);
  const yyyyMM = /^(\d{4})[-/.](\d{1,2})$/.exec(t);
  if (mmYYYY) month = Number(mmYYYY[1]);
  if (yyyyMM) month = Number(yyyyMM[2]);
  if (month !== null && (month < 1 || month > 12)) month = null;
  return { date: month ? `${year}-${String(month).padStart(2, '0')}` : year, jalali: false };
}

export function findDateRange(text: string): ParsedDateRange | null {
  const normalized = normalizeDigits(text);
  const m = RANGE.exec(normalized);
  if (!m?.[1] || !m[2]) return null;
  const start = parseDateToken(m[1]);
  const isPresent = PRESENT.test(m[2].trim());
  const end = isPresent ? { date: null, jalali: false } : parseDateToken(m[2]);
  return {
    start: start.date,
    end: end.date,
    current: isPresent,
    jalali: start.jalali || end.jalali,
    text: m[0],
  };
}

// ---- entries -----------------------------------------------------------------------------

const BULLET = /^\s*(?:[-*•·▪◦‣]|\d+[.)])\s+/;

function stripMarkdown(text: string): string {
  return text
    .replace(/^#+\s*/, '')
    .replace(BULLET, '')
    .replace(/\*\*|__|[*_`]/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .trim();
}

/** Splits "Title at Company" style headers. Returns empty strings when unsure. */
export function splitRole(text: string): { title: string; employer: string } {
  const t = stripMarkdown(text)
    .replace(/[|,–—-]\s*$/, '')
    .replace(/\(\s*\)/g, '')
    .trim();
  const patterns = [
    /^(.+?)\s+(?:at|@)\s+(.+)$/i,
    /^(.+?)\s+در\s+(.+)$/,
    /^(.+?)\s*[|–—]\s*(.+)$/,
    /^(.+?)\s+-\s+(.+)$/,
    /^(.+?),\s+(.+)$/,
  ];
  for (const re of patterns) {
    const m = re.exec(t);
    if (m?.[1] && m[2]) return { title: m[1].trim(), employer: m[2].trim() };
  }
  return { title: t, employer: '' };
}

const DEGREE =
  /\b(b\.?\s?sc|b\.?\s?a|b\.?\s?eng|bachelor|m\.?\s?sc|m\.?\s?a|m\.?\s?eng|master|mba|ph\.?\s?d|doctorate|associate|diploma)\b|کارشناسی ارشد|کارشناسی|کاردانی|دکتری|دکترا|دیپلم|لیسانس|فوق لیسانس/i;
const INSTITUTION =
  /\b(university|college|institute|school|academy)\b|دانشگاه|دانشکده|آموزشکده|پژوهشگاه/i;

const LANGUAGE_NAMES: [RegExp, string][] = [
  [/\benglish\b|انگلیسی/i, 'en'],
  [/\bpersian\b|\bfarsi\b|فارسی/i, 'fa'],
  [/\bgerman\b|آلمانی/i, 'de'],
  [/\bfrench\b|فرانسوی|فرانسه/i, 'fr'],
  [/\barabic\b|عربی/i, 'ar'],
  [/\bturkish\b|ترکی/i, 'tr'],
  [/\bspanish\b|اسپانیایی/i, 'es'],
  [/\bitalian\b|ایتالیایی/i, 'it'],
  [/\brussian\b|روسی/i, 'ru'],
  [/\bchinese\b|چینی/i, 'zh'],
];

function proficiencyOf(text: string): string | null {
  const cefr = /\b([ABC][12])\b/i.exec(normalizeDigits(text));
  if (cefr?.[1]) return cefr[1].toLowerCase();
  if (/\bnative\b|mother tongue|زبان مادری|بومی/i.test(text)) return 'native';
  return null;
}

const MENTION_STOPLIST = new Set([
  'c',
  'go',
  'r',
  'rn',
  'ts',
  'js',
  'pg',
  'next',
  'rest',
  'node',
  'nest',
  'mcp',
  'shell',
  'logging',
  'elastic',
  'mongo',
  'spring',
  'rails',
  'security',
  'testing',
  'monitoring',
  'microservice',
  'سی',
  'گو',
]);

/** Catalog skills mentioned in a line, matched on whole words in English or Persian. */
export function catalogMentions(text: string): { skillId: string; name: string }[] {
  const out: { skillId: string; name: string }[] = [];
  const lower = text.toLowerCase().replace(/\u200c/g, '');
  for (const skill of SKILL_CATALOG) {
    const names = [skill.en, skill.fa, ...skill.aliases]
      .map((n) => n.toLowerCase().replace(/\u200c/g, ''))
      .filter((n) => n.length >= 2 && !MENTION_STOPLIST.has(n));
    const hit = names.some((n) => {
      const escaped = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      return new RegExp(`(?<![\\p{L}\\p{N}+#.])${escaped}(?![\\p{L}\\p{N}+#])`, 'u').test(lower);
    });
    if (hit) out.push({ skillId: skill.id, name: skill.en });
  }
  // "Go" and "C" are only accepted as explicit "Golang" or in a skills list (handled there).
  if (/\bgolang\b/i.test(text) && !out.some((s) => s.skillId === 'go'))
    out.push({ skillId: 'go', name: 'Go' });
  return out;
}

function skillTokens(line: string): string[] {
  let t = stripMarkdown(line);
  // "Backend: Node.js, Go" -> drop the category label.
  const colon = /^([^:：]{1,30})[:：]\s*(.+)$/.exec(t);
  if (colon?.[2]) t = colon[2];
  return t
    .split(/[,،;|•·]|\s\/\s|\s-\s/)
    .map((s) => s.replace(/\(.*?\)/g, '').trim())
    .filter(
      (s) => s.length >= 1 && s.length <= 40 && s.split(/\s+/).length <= 4 && !/^\d+$/.test(s),
    );
}

function excerpt(line: ResumeLine): string {
  return stripMarkdown(line.text).slice(0, 300);
}

/** Parses resume text into proposals. Deterministic; never calls out to anything. */
export function parseResume(text: string, source: ResumeSource): ParsedResume {
  const lines = splitLines(text);
  const persian = (text.match(PERSIAN_LETTER) ?? []).length;
  const latin = (text.match(LATIN_LETTER) ?? []).length;
  const persianShare = persian + latin === 0 ? 0 : persian / (persian + latin);
  const locale: 'en' | 'fa' = persianShare > 0.5 ? 'fa' : 'en';
  const sections = detectSections(lines);
  const proposals: EvidenceProposal[] = [];
  const warnings: string[] = [];
  const keyBase = `resume:${source.contentHash.slice(0, 16)}`;
  const src = (line: ResumeLine | null, reference: string) => ({
    type: 'resume' as const,
    projectId: null,
    scanId: null,
    importId: source.importId,
    path: source.fileName,
    line: line?.number ?? null,
    excerpt: line ? excerpt(line) : null,
    reference,
  });
  const linesOf = (span: ResumeSectionSpan) =>
    lines.filter((l) => l.number >= span.startLine && l.number <= span.endLine && l.text);

  // Contact details anywhere in the document.
  const contact: Extract<ProfileUpdate, { target: 'contact' }> = { target: 'contact' };
  let contactLine: ResumeLine | null = null;
  for (const line of lines) {
    const t = normalizeDigits(line.text);
    const email = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/.exec(t)?.[0];
    if (email && !contact.email) {
      contact.email = email;
      contactLine ??= line;
    }
    const phone = /(\+?\d[\d\s()-]{7,18}\d)/.exec(t.replace(/[A-Za-z0-9._%+-]+@\S+/, ''))?.[1];
    if (phone && !contact.phone && !findDateRange(t) && phone.replace(/\D/g, '').length >= 9) {
      contact.phone = phone.trim();
      contactLine ??= line;
    }
    for (const m of t.matchAll(/https?:\/\/[^\s)>\]]+/g)) {
      const url = m[0].replace(/[.,;]+$/, '');
      contact.links ??= [];
      if (contact.links.length < 10 && !contact.links.some((l) => l.url === url)) {
        const host = /https?:\/\/(?:www\.)?([^/]+)/.exec(url)?.[1] ?? 'Link';
        const label = /github/i.test(host) ? 'GitHub' : /linkedin/i.test(host) ? 'LinkedIn' : host;
        contact.links.push({ label, url });
      }
    }
  }
  const firstLine = lines.find((l) => l.text);
  if (firstLine) {
    const name = stripMarkdown(firstLine.text);
    const words = name.split(/\s+/);
    if (
      words.length >= 2 &&
      words.length <= 5 &&
      name.length <= 60 &&
      !/[@\d:/|]/.test(name) &&
      !sectionOf(name)
    ) {
      contact.fullName = name;
      contactLine = firstLine;
    }
  }
  if (Object.keys(contact).length > 1) {
    const parts = [
      contact.fullName && 'name',
      contact.email && 'email',
      contact.phone && 'phone',
      contact.links?.length &&
        `${contact.links.length} link${contact.links.length === 1 ? '' : 's'}`,
    ].filter(Boolean);
    proposals.push({
      kind: 'profile',
      skillId: null,
      subject: 'Contact details',
      description: `Contact details found in your resume: ${parts.join(', ')}.`,
      basis: 'observed',
      confidence: 'medium',
      source: src(contactLine, 'contact details'),
      profileUpdate: contact,
      dedupeKey: `${keyBase}:contact`,
    });
  }

  const skillSeen = new Set<string>();
  const addSkill = (raw: string, line: ResumeLine, where: 'skills' | 'experience' | 'projects') => {
    let resolved;
    try {
      resolved = resolveSkill(raw);
    } catch {
      return;
    }
    const key = `${where}:${resolved.skillId}`;
    if (skillSeen.has(key)) return;
    skillSeen.add(key);
    const listed = where === 'skills';
    proposals.push({
      kind: 'skill',
      skillId: resolved.skillId,
      subject: resolved.nameEn,
      description: listed
        ? `Your resume lists ${resolved.nameEn} in its skills section.`
        : `Your resume mentions ${resolved.nameEn} in your ${where === 'experience' ? 'work experience' : 'projects'}.`,
      basis: 'observed',
      // A resume is the user's own statement: the text is observed, the skill is self-reported.
      confidence: listed && !resolved.inCatalog ? 'low' : 'medium',
      source: src(line, `${where} section`),
      profileUpdate: null,
      dedupeKey: `${keyBase}:skill:${where}:${resolved.skillId}`,
    });
  };

  for (const span of sections) {
    const body = linesOf(span);
    if (span.section === 'skills') {
      for (const line of body)
        for (const token of skillTokens(line.text)) addSkill(token, line, 'skills');
    }
    if (span.section === 'experience' || span.section === 'projects') {
      for (const line of body) {
        for (const m of catalogMentions(line.text)) addSkill(m.name, line, span.section);
      }
    }
    if (span.section === 'experience') {
      body.forEach((line, i) => {
        const range = findDateRange(line.text);
        if (!range) return;
        let header = stripMarkdown(normalizeDigits(line.text).replace(range.text, ''))
          .replace(/[()[\]|,–—-]+\s*$/, '')
          .replace(/^[()[\]|,–—-]+\s*/, '')
          .trim();
        let headerLine = line;
        if (header.length < 3) {
          const prev = body
            .slice(Math.max(0, i - 2), i)
            .reverse()
            .find((l) => !BULLET.test(l.text) && stripMarkdown(l.text).length >= 3);
          if (prev) {
            header = stripMarkdown(prev.text);
            headerLine = prev;
          }
        }
        if (!header) return;
        let { title, employer } = splitRole(header);
        // "Company" on the heading line and "Title" on the next plain line.
        if (!employer) {
          const next = body[i + 1];
          if (
            next &&
            !BULLET.test(next.text) &&
            !findDateRange(next.text) &&
            stripMarkdown(next.text).length <= 80
          ) {
            employer = title;
            title = stripMarkdown(next.text);
          }
        }
        proposals.push({
          kind: 'profile',
          skillId: null,
          subject: employer ? `${title} at ${employer}` : title,
          description: `Work experience found in your resume: ${header} (${range.text}).${range.jalali ? ' The dates are in the Jalali calendar; enter them as Gregorian dates when you review this item.' : ''}${!employer ? ' The employer could not be separated from the title; edit it before approving.' : ''}`,
          basis: 'observed',
          confidence: employer && range.start ? 'medium' : 'low',
          source: src(headerLine, 'experience entry'),
          profileUpdate: {
            target: 'experience',
            employerName: employer,
            title,
            startDate: range.start,
            endDate: range.current ? null : range.end,
            current: range.current,
            dateText: range.text,
          },
          dedupeKey: `${keyBase}:experience:${headerLine.number}`,
        });
        if (range.jalali)
          warnings.push(
            `Line ${line.number}: Jalali dates are kept as text; enter Gregorian dates in review.`,
          );
      });
    }
    if (span.section === 'education') {
      for (const line of body) {
        const t = stripMarkdown(normalizeDigits(line.text));
        if (!DEGREE.test(t) && !INSTITUTION.test(t)) continue;
        const range = findDateRange(t);
        const clean = range
          ? t
              .replace(range.text, '')
              .replace(/[()[\]|,–—-]+\s*$/, '')
              .trim()
          : t;
        const parts = clean.split(/\s*[,،|–—]\s*|\s+-\s+|\s+at\s+|\s+در\s+/i).filter(Boolean);
        const institution = parts.find((p) => INSTITUTION.test(p)) ?? '';
        const degree = parts.find((p) => DEGREE.test(p)) ?? null;
        const field = parts.find((p) => p !== institution && p !== degree) ?? null;
        proposals.push({
          kind: 'profile',
          skillId: null,
          subject: institution || degree || clean.slice(0, 80),
          description: `Education found in your resume: ${clean}${range ? ` (${range.text})` : ''}.${!institution ? ' The institution could not be identified; edit it before approving.' : ''}`,
          basis: 'observed',
          confidence: institution ? 'medium' : 'low',
          source: src(line, 'education entry'),
          profileUpdate: {
            target: 'education',
            institution,
            degree,
            fieldOfStudy: field,
            startDate: range?.start ?? null,
            endDate: range?.end ?? null,
            dateText: range?.text ?? null,
          },
          dedupeKey: `${keyBase}:education:${line.number}`,
        });
      }
    }
    if (span.section === 'languages') {
      const seenLanguages = new Set<string>();
      for (const line of body) {
        for (const segment of line.text.split(/[,،;|]/)) {
          for (const [re, code] of LANGUAGE_NAMES) {
            if (!re.test(segment) || seenLanguages.has(code)) continue;
            seenLanguages.add(code);
            const proficiency = proficiencyOf(segment);
            proposals.push({
              kind: 'profile',
              skillId: null,
              subject: `Language: ${code}`,
              description: `Your resume lists the language "${code}"${proficiency ? ` at level ${proficiency}` : ' without a CEFR level; set one when you review this item'}.`,
              basis: 'observed',
              confidence: proficiency ? 'medium' : 'low',
              source: src(line, 'languages section'),
              profileUpdate: { target: 'language', languageCode: code, proficiency },
              dedupeKey: `${keyBase}:language:${code}`,
            });
          }
        }
      }
    }
  }
  if (sections.every((s) => s.section === 'contact')) {
    warnings.push(
      'No resume sections (Experience, Education, Skills...) were recognised; only contact details were extracted.',
    );
  }
  return { locale, persianShare, sections, proposals, warnings };
}
