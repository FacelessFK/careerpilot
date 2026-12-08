/**
 * Turns a job page's HTML into plain text. The page is untrusted: scripts never run, nothing is
 * fetched from it, and only text is kept. A schema.org JobPosting (JSON-LD) is preferred when
 * the page has one, because it carries the title, employer and description without page chrome.
 */
export interface ExtractedJobPage {
  text: string;
  title: string | null;
  company: string | null;
  /** True when the text came from a schema.org JobPosting block. */
  structured: boolean;
}

const NAMED: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  zwnj: '‌',
  zwj: '‍',
  rlm: '‏',
  lrm: '‎',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  bull: '•',
  middot: '·',
  laquo: '«',
  raquo: '»',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
};

export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, body: string) => {
    if (body[0] === '#') {
      const code =
        body[1] === 'x' || body[1] === 'X' ? parseInt(body.slice(2), 16) : Number(body.slice(1));
      if (
        !Number.isFinite(code) ||
        code < 32 ||
        code > 0x10ffff ||
        (code >= 0xd800 && code <= 0xdfff)
      ) {
        return code === 9 || code === 10 ? String.fromCodePoint(code) : '';
      }
      return String.fromCodePoint(code);
    }
    return NAMED[body.toLowerCase()] ?? m;
  });
}

/** HTML fragment to text with line breaks for block elements and "- " for list items. */
export function htmlToText(html: string): string {
  let s = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(
      /<(script|style|noscript|svg|template|iframe|object|head|nav|footer|form|button|select)\b[\s\S]*?<\/\1\s*>/gi,
      ' ',
    );
  s = s
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(
      /<\/?(p|div|section|article|main|header|ul|ol|table|tr|h[1-6]|dl|dt|dd|blockquote|pre)\b[^>]*>/gi,
      '\n',
    )
    .replace(/<\/(td|th)>/gi, ' ')
    .replace(/<[^>]+>/g, '');
  return decodeEntities(s)
    .split('\n')
    .map((l) => l.replace(/[ \t\u00a0]+/g, ' ').trim())
    .filter((l, i, all) => l !== '' || (i > 0 && all[i - 1] !== ''))
    .join('\n')
    .trim();
}

function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : v === undefined || v === null ? [] : [v];
}

function findJobPosting(node: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 6 || !node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const n of node) {
      const f = findJobPosting(n, depth + 1);
      if (f) return f;
    }
    return null;
  }
  const o = node as Record<string, unknown>;
  if (asArray(o['@type']).some((t) => t === 'JobPosting')) return o;
  return findJobPosting(o['@graph'], depth + 1);
}

function textOf(v: unknown): string | null {
  if (typeof v === 'string') return v.trim() || null;
  if (v && typeof v === 'object' && 'name' in v && typeof v.name === 'string') {
    return (v as { name: string }).name.trim() || null;
  }
  return null;
}

function locationText(v: unknown): string | null {
  const parts: string[] = [];
  for (const loc of asArray(v)) {
    if (!loc || typeof loc !== 'object') continue;
    const address = (loc as Record<string, unknown>)['address'];
    if (address && typeof address === 'object') {
      const a = address as Record<string, unknown>;
      const p = [a['addressLocality'], a['addressRegion'], textOf(a['addressCountry'])]
        .filter((x): x is string => typeof x === 'string' && x.trim() !== '')
        .join(', ');
      if (p) parts.push(p);
    } else {
      const name = textOf(loc);
      if (name) parts.push(name);
    }
  }
  return parts.length ? parts.join('; ') : null;
}

function fromJsonLd(html: string): ExtractedJobPage | null {
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  for (const m of html.matchAll(re)) {
    let data: unknown;
    try {
      data = JSON.parse(m[1] ?? '');
    } catch {
      continue;
    }
    const job = findJobPosting(data);
    if (!job) continue;
    const title = textOf(job['title']);
    const company = textOf(job['hiringOrganization']);
    const description =
      typeof job['description'] === 'string' ? htmlToText(decodeEntities(job['description'])) : '';
    if (!description) continue;
    const lines: string[] = [];
    if (title) lines.push(title, '');
    if (company) lines.push(`Company: ${company}`);
    const employment = asArray(job['employmentType'])
      .filter((x) => typeof x === 'string')
      .join(', ');
    if (employment) lines.push(`Employment type: ${employment}`);
    if (job['jobLocationType'] === 'TELECOMMUTE') lines.push('Location type: remote (TELECOMMUTE)');
    const location = locationText(job['jobLocation']);
    if (location) lines.push(`Location: ${location}`);
    const applicants = asArray(job['applicantLocationRequirements'])
      .map(textOf)
      .filter((x): x is string => !!x)
      .join(', ');
    if (applicants) lines.push(`Applicant location requirements: ${applicants}`);
    lines.push('', description);
    return { text: lines.join('\n').trim(), title, company, structured: true };
  }
  return null;
}

export function extractJobPage(html: string): ExtractedJobPage {
  const structured = fromJsonLd(html);
  if (structured) return structured;
  const og = /<meta\b[^>]*property\s*=\s*["']og:title["'][^>]*content\s*=\s*["']([^"']*)["']/i.exec(
    html,
  );
  const titleTag = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = decodeEntities((og?.[1] ?? titleTag?.[1] ?? '').trim()) || null;
  const main =
    /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(html)?.[1] ??
    /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(html)?.[1] ??
    /<body\b[^>]*>([\s\S]*?)<\/body>/i.exec(html)?.[1] ??
    html;
  return { text: htmlToText(main), title, company: null, structured: false };
}
