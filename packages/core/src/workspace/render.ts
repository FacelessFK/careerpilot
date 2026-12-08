import { countryName } from '../countries.js';
import { formatPartialDate, type CalendarChoice } from '../dates.js';
import type { Locale } from '../i18n.js';
import {
  LABELS,
  languageName,
  proficiencyLabel,
  type ResumeDocument,
  type WorkspaceContent,
} from './document.js';

/**
 * A flat list of blocks that every renderer (Markdown, DOCX, PDF, terminal) lays out the same
 * way, so the exported files say exactly what the user reviewed.
 */
export type Block =
  | { type: 'name'; text: string }
  | { type: 'headline'; text: string }
  | { type: 'contact'; text: string }
  | { type: 'notice'; text: string }
  | { type: 'heading'; text: string }
  | { type: 'entry'; title: string; meta: string }
  | { type: 'bullet'; text: string }
  | { type: 'paragraph'; text: string };

export interface RenderOptions {
  /** Adds a "DRAFT - not approved" notice. */
  draft: boolean;
  calendar?: CalendarChoice;
}

function sep(locale: Locale): string {
  return locale === 'fa' ? '، ' : ', ';
}

/** Right-to-left mark: invisible, ends a run so the next item does not merge with it. */
export const RLM = '\u200F';

/**
 * Joins list items. In Persian each item is followed by an RLM, so neighbouring English items
 * ("sara@example.com | Tehran") stay separate and appear right to left in reading order,
 * instead of merging into one left-to-right run.
 */
function joinItems(parts: (string | null | undefined)[], separator: string, locale: Locale) {
  const items = parts.filter((p): p is string => Boolean(p));
  return locale === 'fa' ? items.map((p) => p + RLM).join(separator) : items.join(separator);
}

function dateRange(
  start: string | null,
  end: string | null,
  current: boolean,
  locale: Locale,
  calendar: CalendarChoice,
): string {
  const f = (d: string) => formatPartialDate(d, locale, calendar);
  if (!start && !end) return '';
  const tail = current ? LABELS[locale].present : end ? f(end) : '';
  return start ? (tail ? `${f(start)} – ${tail}` : f(start)) : tail;
}

function place(city: string | null, country: string | null, locale: Locale): string {
  return joinItems([city, country ? countryName(country, locale) : null], sep(locale), locale);
}

function contactLine(doc: WorkspaceContent): string {
  const c = doc.contact;
  return joinItems(
    [c.email, c.phone, place(c.city, c.countryCode, doc.locale), ...c.links.map((l) => l.url)],
    ' | ',
    doc.locale,
  );
}

export function documentBlocks(doc: WorkspaceContent, options: RenderOptions): Block[] {
  const calendar = options.calendar ?? 'gregorian';
  const L = LABELS[doc.locale];
  const blocks: Block[] = [];
  if (options.draft) blocks.push({ type: 'notice', text: L.draft });
  blocks.push({ type: 'name', text: doc.contact.fullName });
  if (doc.kind === 'cover_letter') {
    const contact = contactLine(doc);
    if (contact) blocks.push({ type: 'contact', text: contact });
    const to = [doc.recipient.company, doc.recipient.jobTitle].filter(Boolean).join(' — ');
    if (to) blocks.push({ type: 'headline', text: to });
    blocks.push({ type: 'paragraph', text: doc.greeting });
    for (const p of doc.paragraphs) {
      blocks.push({ type: 'paragraph', text: p.map((c) => c.text.trim()).join(' ') });
    }
    for (const line of doc.closing.split('\n')) blocks.push({ type: 'paragraph', text: line });
    return blocks;
  }
  if (doc.headline) blocks.push({ type: 'headline', text: doc.headline.text });
  const contact = contactLine(doc);
  if (contact) blocks.push({ type: 'contact', text: contact });
  for (const section of doc.sectionOrder) blocks.push(...sectionBlocks(doc, section, calendar));
  return blocks;
}

function sectionBlocks(
  doc: ResumeDocument,
  section: ResumeDocument['sectionOrder'][number],
  calendar: CalendarChoice,
): Block[] {
  const l = doc.locale;
  const L = LABELS[l];
  const out: Block[] = [];
  const heading = () => out.push({ type: 'heading', text: L[section] });
  switch (section) {
    case 'summary':
      if (!doc.summary.length) break;
      heading();
      out.push({ type: 'paragraph', text: doc.summary.map((c) => c.text.trim()).join(' ') });
      break;
    case 'experience':
      if (!doc.experience.length) break;
      heading();
      for (const e of doc.experience) {
        const arrangement =
          e.arrangement === 'remote' || e.arrangement === 'hybrid' || e.arrangement === 'onsite'
            ? L[e.arrangement]
            : null;
        out.push({
          type: 'entry',
          title: joinItems([e.title, e.employerName], ' — ', l),
          meta: joinItems(
            [
              dateRange(e.startDate, e.endDate, e.current, l, calendar),
              place(e.city, e.countryCode, l),
              arrangement,
            ],
            ' · ',
            l,
          ),
        });
        for (const b of e.bullets) out.push({ type: 'bullet', text: b.text });
      }
      break;
    case 'projects':
      if (!doc.projects.length) break;
      heading();
      for (const p of doc.projects) {
        out.push({ type: 'entry', title: p.name, meta: '' });
        for (const b of p.bullets) out.push({ type: 'bullet', text: b.text });
      }
      break;
    case 'skills':
      if (!doc.skills.length) break;
      heading();
      out.push({
        type: 'paragraph',
        text: joinItems(
          doc.skills.map((s) => s.name),
          ' · ',
          l,
        ),
      });
      break;
    case 'education':
      if (!doc.education.length) break;
      heading();
      for (const e of doc.education) {
        const what = joinItems([e.degree, e.fieldOfStudy], sep(l), l);
        out.push({
          type: 'entry',
          title: joinItems([what, e.institution], ' — ', l),
          meta: dateRange(e.startDate, e.endDate, false, l, calendar),
        });
        for (const b of e.bullets) out.push({ type: 'bullet', text: b.text });
      }
      break;
    case 'languages':
      if (!doc.languages.length) break;
      heading();
      for (const lang of doc.languages) {
        out.push({
          type: 'bullet',
          text: `${languageName(lang.languageCode, l)} — ${proficiencyLabel(lang.proficiency, l)}`,
        });
      }
      break;
    case 'achievements':
      if (!doc.achievements.length) break;
      heading();
      for (const a of doc.achievements) out.push({ type: 'bullet', text: a.text });
      break;
  }
  return out;
}

function mdEscape(text: string): string {
  return text.replace(/([\\`*_[\]<>#|])/g, '\\$1');
}

/** Markdown. Persian documents are wrapped in an RTL container that GitHub and most viewers honour. */
export function renderMarkdown(doc: WorkspaceContent, options: RenderOptions): string {
  const lines: string[] = [];
  for (const b of documentBlocks(doc, options)) {
    switch (b.type) {
      case 'notice':
        lines.push(`> **${mdEscape(b.text)}**`, '');
        break;
      case 'name':
        lines.push(`# ${mdEscape(b.text)}`, '');
        break;
      case 'headline':
        lines.push(`**${mdEscape(b.text)}**`, '');
        break;
      case 'contact':
        lines.push(mdEscape(b.text), '');
        break;
      case 'heading':
        lines.push(`## ${mdEscape(b.text)}`, '');
        break;
      case 'entry':
        lines.push(`### ${mdEscape(b.title)}`, '');
        if (b.meta) lines.push(`*${mdEscape(b.meta)}*`, '');
        break;
      case 'bullet':
        lines.push(`- ${mdEscape(b.text)}`);
        break;
      case 'paragraph':
        if (lines.at(-1)?.startsWith('- ')) lines.push('');
        lines.push(mdEscape(b.text), '');
        break;
    }
  }
  const body = lines
    .join('\n')
    .replace(/(^- .*\n)(?!- |\n)/gm, '$1\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return doc.direction === 'rtl' ? `<div dir="rtl" lang="fa">\n\n${body}\n\n</div>\n` : `${body}\n`;
}

/** Plain text for the terminal. */
export function renderPlainText(doc: WorkspaceContent, options: RenderOptions): string {
  const out: string[] = [];
  for (const b of documentBlocks(doc, options)) {
    switch (b.type) {
      case 'notice':
        out.push(`[${b.text}]`);
        break;
      case 'name':
        out.push(b.text.toUpperCase());
        break;
      case 'heading':
        out.push('', b.text.toUpperCase());
        break;
      case 'entry':
        out.push(b.title + (b.meta ? `  (${b.meta})` : ''));
        break;
      case 'bullet':
        out.push(`  • ${b.text}`);
        break;
      default:
        out.push(b.text);
    }
  }
  return out.join('\n');
}
