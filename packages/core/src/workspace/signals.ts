import { normalizeDigits } from '../i18n.js';
import { SKILL_CATALOG } from '../skills.js';

/**
 * Factual signals in free text: numbers and technology names. Resume claims, cover letters and
 * translations are checked with these, so a claim cannot carry a number or a technology that its
 * cited facts do not contain, and an English text and its Persian translation must agree.
 *
 * These checks are deliberately simple and explainable. They catch invented metrics, changed
 * numbers and added technologies; they cannot judge meaning (see docs/RESUME_WORKSPACE.md).
 */

/**
 * Numbers in a text, normalized: Persian and Arabic-Indic digits become ASCII, thousands
 * separators are removed ("1,000", "۱٬۰۰۰" -> "1000"), decimal separators become "." and leading
 * zeros are dropped. Ordinal and unit suffixes are ignored ("3+", "40%" -> "3", "40").
 */
export function extractNumbers(text: string): string[] {
  const t = normalizeDigits(text).replace(/٬/g, ',').replace(/٫/g, '.');
  const out: string[] = [];
  // A number: digits with optional thousands groups and an optional decimal part. Digits that
  // are part of a word ("ES2024", "S3", "k8s", "Vue3") are names, not quantities.
  const re = /(?<![\p{L}\d_.])(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?(?![\p{L}\d_])/gu;
  for (const m of t.matchAll(re)) {
    const whole = (m[1] ?? '').replace(/,/g, '').replace(/^0+(?=\d)/, '');
    const frac = m[2]?.replace(/0+$/, '');
    out.push(frac ? `${whole}.${frac}` : whole);
  }
  return out;
}

/** Numbers present in `text` but not in `allowed`, each reported once. */
export function unexpectedNumbers(text: string, allowed: Iterable<string>): string[] {
  const ok = new Set(allowed);
  return [...new Set(extractNumbers(text))].filter((n) => !ok.has(n));
}

interface TechPattern {
  skillId: string;
  re: RegExp;
  /** The word is also an ordinary word ("Go", "React", "Spring"): a mismatch is only a warning. */
  ambiguous: boolean;
}

/**
 * Names that are also ordinary English words or letters. They only count when written with the
 * catalog's capitalization, and a mismatch on them is reported as a warning, not an error.
 */
const AMBIGUOUS = new Set([
  'go',
  'c',
  'r',
  'rust',
  'swift',
  'dart',
  'spring',
  'express',
  'flask',
  'next',
  'react',
  'vue',
  'angular',
  'nest',
  'node',
  'shell',
  'rails',
  'rest',
  'elastic',
  'testing',
  'logging',
  'monitoring',
  'security',
  'git',
  'bun',
  'ruby',
  'java',
  'azure',
  'rn',
  'pg',
  'ts',
  'js',
  'py',
  'ror',
]);

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/** Persian text is compared with zero-width non-joiners and Arabic letter variants removed. */
function foldPersian(text: string): string {
  return text.replace(/[‌‏‎]/g, '').replace(/ي/g, 'ی').replace(/ك/g, 'ک');
}

function buildPatterns(extra: readonly { skillId: string; names: readonly string[] }[]) {
  const patterns: TechPattern[] = [];
  const add = (skillId: string, name: string) => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const persian = /[؀-ۿ]/.test(trimmed);
    const lower = trimmed.toLowerCase();
    const ambiguous = AMBIGUOUS.has(lower);
    if (persian) {
      const folded = foldPersian(trimmed);
      patterns.push({
        skillId,
        re: new RegExp(`(?<![\\p{L}\\p{N}])${escapeRe(folded)}(?![\\p{L}\\p{N}])`, 'u'),
        ambiguous: false,
      });
      return;
    }
    // Latin names: word boundaries that also respect "+", "#" and "." in names like C++, C#, .NET.
    const body = escapeRe(trimmed);
    const flags = ambiguous ? 'u' : 'iu';
    patterns.push({
      skillId,
      re: new RegExp(
        `(?<![\\p{L}\\p{N}_+#.])${body}(?![\\p{L}\\p{N}_+#]|\\.[\\p{L}\\p{N}])`,
        flags,
      ),
      ambiguous,
    });
  };
  for (const skill of SKILL_CATALOG) {
    // Ambiguous words only match in the catalog's own capitalization ("Go", not "go").
    add(skill.id, skill.en);
    add(skill.id, skill.fa);
    for (const alias of skill.aliases) {
      if (AMBIGUOUS.has(alias.toLowerCase()) && alias.toLowerCase() !== skill.en.toLowerCase()) {
        continue;
      }
      add(skill.id, alias);
    }
  }
  for (const e of extra) for (const n of e.names) add(e.skillId, n);
  return patterns;
}

const CATALOG_PATTERNS = buildPatterns([]);

export interface TechnologyMatch {
  skillId: string;
  ambiguous: boolean;
}

/**
 * Technologies named in a text (catalog skills in English or Persian, plus any extra custom
 * skills). Returns each skill once; `ambiguous` is true when every match was an ambiguous word.
 */
export function detectTechnologies(
  text: string,
  extra: readonly { skillId: string; names: readonly string[] }[] = [],
): TechnologyMatch[] {
  const patterns = extra.length ? [...CATALOG_PATTERNS, ...buildPatterns(extra)] : CATALOG_PATTERNS;
  const folded = foldPersian(text);
  const found = new Map<string, boolean>();
  for (const p of patterns) {
    if (!p.re.test(folded)) continue;
    const prev = found.get(p.skillId);
    found.set(p.skillId, prev === undefined ? p.ambiguous : prev && p.ambiguous);
  }
  // "React Native" also contains "React"; "Node.js" inside "Node.js" is one skill. Drop the
  // shorter skill when its only matches are inside a longer matched name.
  if (found.has('react-native') && !/(?<![\p{L}])React(?!\s+Native)/u.test(text)) {
    found.delete('react');
  }
  if (found.has('aspnet') && !/(?<![\p{L}.])\.NET/u.test(text.replace(/ASP\.NET/g, ''))) {
    found.delete('dotnet');
  }
  if (found.has('rails') && !/\bRuby\b(?!\s+on\s+Rails)/u.test(text)) found.delete('ruby');
  return [...found].map(([skillId, ambiguous]) => ({ skillId, ambiguous }));
}

export function technologyIds(
  text: string,
  extra: readonly { skillId: string; names: readonly string[] }[] = [],
): string[] {
  return detectTechnologies(text, extra).map((m) => m.skillId);
}

/** Years (four-digit numbers between 1900 and 2200) and Jalali years (1300-1499) in a text. */
export function extractYears(text: string): string[] {
  return extractNumbers(text).filter((n) => {
    const v = Number(n);
    return Number.isInteger(v) && ((v >= 1900 && v <= 2200) || (v >= 1300 && v <= 1499));
  });
}

/** Share of letters in Persian/Arabic script, from 0 to 1. */
export function persianShare(text: string): number {
  let persian = 0;
  let latin = 0;
  for (const ch of text) {
    if (/[؀-ۿ]/.test(ch)) persian++;
    else if (/[A-Za-z]/.test(ch)) latin++;
  }
  return persian + latin === 0 ? 0 : persian / (persian + latin);
}
