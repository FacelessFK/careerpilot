import { CareerPilotError } from '../errors.js';
import { normalizeDigits, type Locale } from '../i18n.js';
import type { Timestamps } from '../model.js';
import type { SkillEvidenceSummary } from '../evidence/service.js';
import { persianShare, technologyIds } from './signals.js';

/**
 * Manual job intake and requirement analysis (deterministic; no AI).
 *
 * A job posting is untrusted text from the web or from the user's clipboard. It is stored and
 * analysed, never followed: nothing in it can change what CareerPilot does. Eligibility (work
 * location, sponsorship) is not evaluated here; that gate arrives with job discovery in v0.4.
 */
export const JOB_SOURCES = ['pasted_text', 'file', 'url', 'host'] as const;
export type JobSource = (typeof JOB_SOURCES)[number];

export interface JobPosting extends Timestamps {
  id: string;
  source: JobSource;
  sourceUrl: string | null;
  /** When the URL was fetched (url source only). */
  retrievedAt: string | null;
  title: string | null;
  company: string | null;
  locale: Locale;
  text: string;
  textHash: string;
  analysis: JobAnalysis;
  archived: boolean;
}

export const REQUIREMENT_KINDS = ['must', 'nice', 'responsibility'] as const;
export type RequirementKind = (typeof REQUIREMENT_KINDS)[number];

export interface JobRequirement {
  id: string;
  kind: RequirementKind;
  /** 1-based line in the stored text. */
  line: number;
  text: string;
  skills: string[];
  years: number | null;
}

export interface JobSignal {
  value: string;
  line: number;
  snippet: string;
}

export interface JobAnalysis {
  version: 1;
  locale: Locale;
  titleGuess: string | null;
  sections: { kind: RequirementKind | 'other'; heading: string; line: number }[];
  requirements: JobRequirement[];
  /** Every technology named anywhere in the posting. */
  technologies: string[];
  seniority: JobSignal[];
  employmentType: JobSignal[];
  arrangement: JobSignal[];
  yearsRequired: JobSignal | null;
  languages: JobSignal[];
  warnings: string[];
}

export const MAX_JOB_TEXT = 60_000;
const MIN_JOB_TEXT = 40;

/** Cleans pasted or extracted text: control characters, line endings, runs of blank lines. */
export function cleanJobText(raw: string): string {
  const text = raw
    .replace(/\r\n?/g, '\n')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .split('\n')
    .map((l) => l.trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  if (text.length < MIN_JOB_TEXT) {
    throw new CareerPilotError(
      'VALIDATION',
      `The job text is too short (${text.length} characters). Paste the full job description.`,
    );
  }
  if (text.length > MAX_JOB_TEXT) {
    throw new CareerPilotError(
      'VALIDATION',
      `The job text is too long (${text.length} characters, at most ${MAX_JOB_TEXT}). Paste only the job description.`,
    );
  }
  return text;
}

const HEADINGS: { kind: RequirementKind | 'other'; re: RegExp }[] = [
  {
    kind: 'nice',
    re: /(nice[- ]to[- ]have|bonus|preferred|good to have|desired|pluses|plus points|امتیاز|مزیت|ترجیح)/i,
  },
  {
    kind: 'must',
    re: /^(requirements?|qualifications?|minimum qualifications|basic qualifications|what you('ll| will)? (need|bring)|must[- ]haves?|required( skills| qualifications)?|you (have|bring)|about you|who you are|skills( and experience)?|your (profile|skills|experience)|نیازمندی|الزامات|شرایط احراز|مهارت|شرایط|توانمندی|دانش فنی)/i,
  },
  {
    kind: 'responsibility',
    re: /^(responsibilities|key responsibilities|what you('ll| will) do|the role|your role|role|duties|your mission|in this role|شرح (وظایف|شغل)|وظایف|مسئولیت|مسئولیت‌ها|انتظارات)/i,
  },
  {
    kind: 'other',
    re: /^(about (us|the company|the team)|benefits|perks|we offer|why (join|us)|compensation|salary|how to apply|درباره (ما|شرکت)|مزایا|چرا ما|حقوق)/i,
  },
];

const NICE_MARKER =
  /\b(nice to have|is a plus|a plus|bonus|preferred|preferably|ideally|desirable)\b|امتیاز|مزیت|ترجیحا|ترجیحاً/i;
const REQUIREMENT_HINT =
  /\b(experience (with|in)|knowledge of|proficien|familiar|understanding of|expertise|hands-on|ability to|years?)\b|سابقه|تسلط|آشنایی|دانش|توانایی|مهارت/i;

function headingKind(line: string): RequirementKind | 'other' | null {
  const t = line
    .replace(/^#+\s*/, '')
    .replace(/[:：]\s*$/, '')
    .trim();
  if (!t || t.length > 60) return null;
  const looksLikeHeading =
    /[:：]\s*$/.test(line) ||
    /^#+\s/.test(line) ||
    (!/[.!?؟]$/.test(t) && t.split(/\s+/).length <= 6);
  if (!looksLikeHeading) return null;
  for (const h of HEADINGS) if (h.re.test(t)) return h.kind;
  return null;
}

function bullet(line: string): string | null {
  const m = /^(?:[-*•·●▪◦–]|\d{1,2}[.)]|[۰-۹]{1,2}[.)-])\s*(.+)$/.exec(line);
  return m?.[1]?.trim() ?? null;
}

function signals(lines: string[], patterns: { value: string; re: RegExp }[]): JobSignal[] {
  const out: JobSignal[] = [];
  const seen = new Set<string>();
  lines.forEach((l, i) => {
    for (const p of patterns) {
      if (seen.has(p.value) || !p.re.test(l)) continue;
      seen.add(p.value);
      out.push({ value: p.value, line: i + 1, snippet: snippet(l) });
    }
  });
  return out;
}

function snippet(l: string): string {
  return l.length > 200 ? l.slice(0, 199) + '…' : l;
}

const YEARS_RE =
  /(\d{1,2})\s*\+?\s*(?:-\s*\d{1,2}\s*)?(?:years?|yrs)|(?:حداقل\s*)?(\d{1,2})\s*\+?\s*سال/i;

/** Splits a posting into requirements and signals. */
export function analyzeJob(
  text: string,
  extraSkills: { skillId: string; names: string[] }[] = [],
): JobAnalysis {
  const lines = text.split('\n');
  const locale: Locale = persianShare(text) > 0.4 ? 'fa' : 'en';
  const sections: JobAnalysis['sections'] = [];
  const requirements: JobRequirement[] = [];
  let current: RequirementKind | 'other' | null = null;
  lines.forEach((raw, i) => {
    const line = raw.trim();
    if (!line) return;
    const h = headingKind(line);
    if (h) {
      current = h;
      sections.push({ kind: h, heading: line.replace(/[:：]\s*$/, ''), line: i + 1 });
      return;
    }
    const item = bullet(line);
    const body = item ?? line;
    const skills = technologyIds(body, extraSkills);
    let kind: RequirementKind | null = null;
    if (current === 'must' || current === 'nice' || current === 'responsibility') {
      kind = current;
      if (kind === 'must' && NICE_MARKER.test(body)) kind = 'nice';
    } else if (current !== 'other' && (skills.length || item) && REQUIREMENT_HINT.test(body)) {
      kind = NICE_MARKER.test(body) ? 'nice' : 'must';
    }
    if (!kind) return;
    if (body.length < 3) return;
    const ym = YEARS_RE.exec(normalizeDigits(body));
    requirements.push({
      id: `r${requirements.length + 1}`,
      kind,
      line: i + 1,
      text: snippet(body),
      skills,
      years: ym ? Number(ym[1] ?? ym[2]) : null,
    });
  });
  const normalizedLines = lines.map((l) => normalizeDigits(l));
  const yearsLine = normalizedLines.findIndex((l) => YEARS_RE.test(l));
  const ym = yearsLine >= 0 ? YEARS_RE.exec(normalizedLines[yearsLine] ?? '') : null;
  const first = lines.find((l) => l.trim())?.trim() ?? null;
  const warnings: string[] = [];
  if (!requirements.length) {
    warnings.push(
      'No requirement list was recognised. Check the analysis, or paste the text with its headings (for example "Requirements").',
    );
  }
  return {
    version: 1,
    locale,
    titleGuess:
      first && first.length <= 80 && !/[.!?؟]$/.test(first) ? first.replace(/^#+\s*/, '') : null,
    sections,
    requirements,
    technologies: technologyIds(text, extraSkills),
    seniority: signals(lines, [
      { value: 'intern', re: /\bintern(ship)?\b|کارآموز/i },
      { value: 'junior', re: /\b(junior|jr\.?|entry[- ]level)\b|جونیور|تازه[‌ ]?کار/i },
      { value: 'mid', re: /\b(mid[- ]?level|intermediate)\b|میان[‌ ]?رده|مید ?لول/i },
      { value: 'senior', re: /\b(senior|sr\.)\b|ارشد|سنیور/i },
      { value: 'staff', re: /\bstaff (engineer|developer)\b/i },
      { value: 'principal', re: /\bprincipal\b/i },
      {
        value: 'lead',
        re: /\b(tech(nical)? lead|team lead|lead (engineer|developer))\b|سرپرست|لید/i,
      },
    ]),
    employmentType: signals(lines, [
      { value: 'full_time', re: /\bfull[- ]?time\b|تمام[‌ ]?وقت/i },
      {
        value: 'contract',
        re: /\b(contract(or)?|freelance|fixed[- ]term)\b|قرارداد(ی)?|پروژه[‌ ]?ای/i,
      },
      { value: 'part_time', re: /\bpart[- ]?time\b|پاره[‌ ]?وقت/i },
    ]),
    arrangement: signals(lines, [
      { value: 'remote', re: /\bremote\b|دورکاری|ریموت/i },
      { value: 'hybrid', re: /\bhybrid\b|هیبرید|ترکیبی/i },
      { value: 'onsite', re: /\bon[- ]?site\b|\bin[- ]office\b|حضوری/i },
    ]),
    yearsRequired:
      ym && yearsLine >= 0
        ? {
            value: String(Number(ym[1] ?? ym[2])),
            line: yearsLine + 1,
            snippet: snippet(lines[yearsLine]?.trim() ?? ''),
          }
        : null,
    languages: signals(lines, [
      { value: 'en', re: /\benglish\b|انگلیسی/i },
      { value: 'fa', re: /\b(persian|farsi)\b|فارسی/i },
      { value: 'de', re: /\bgerman\b|آلمانی/i },
    ]),
    warnings,
  };
}

export type SkillStrength = 'verified' | 'supported' | 'declared' | 'pending' | 'none';

/** How well the candidate can back each skill: approved evidence beats a declaration. */
export function candidateSkillStrengths(
  summary: readonly SkillEvidenceSummary[],
  profileSkillIds: readonly string[],
): Map<string, SkillStrength> {
  const out = new Map<string, SkillStrength>();
  for (const id of profileSkillIds) out.set(id, 'declared');
  for (const s of summary) {
    if (s.confidence === 'verified' || s.confidence === 'supported')
      out.set(s.skillId, s.confidence);
    else if (!out.has(s.skillId) && s.proposed > 0) out.set(s.skillId, 'pending');
  }
  return out;
}

export type MatchStatus = 'strong' | 'partial' | 'gap' | 'unknown';

export interface RequirementMatch {
  requirementId: string;
  kind: RequirementKind;
  line: number;
  text: string;
  status: MatchStatus;
  skills: { skillId: string; strength: SkillStrength }[];
  note: string;
}

export interface JobMatch {
  requirements: RequirementMatch[];
  counts: Record<MatchStatus, number>;
  /** Every technology in the posting with the candidate's strength. */
  technologies: { skillId: string; strength: SkillStrength; required: boolean }[];
  note: string;
}

const STRONG: SkillStrength[] = ['verified', 'supported'];

/**
 * Matches requirements with the candidate's skills. Requirements without a recognisable
 * technology are `unknown`: the user (or their AI host) judges them; CareerPilot does not guess.
 */
export function matchJob(analysis: JobAnalysis, strengths: Map<string, SkillStrength>): JobMatch {
  const requirements = analysis.requirements
    .filter((r) => r.kind !== 'responsibility' || r.skills.length)
    .map((r): RequirementMatch => {
      const skills = r.skills.map((skillId) => ({
        skillId,
        strength: strengths.get(skillId) ?? 'none',
      }));
      let status: MatchStatus;
      let note: string;
      if (!skills.length) {
        status = 'unknown';
        note = 'No technology recognised; judge this requirement yourself.';
      } else if (skills.every((s) => STRONG.includes(s.strength))) {
        status = 'strong';
        note = 'Backed by approved evidence.';
      } else if (skills.some((s) => STRONG.includes(s.strength) || s.strength === 'declared')) {
        status = 'partial';
        const weak = skills.filter((s) => !STRONG.includes(s.strength)).map((s) => s.skillId);
        note = `Not backed by approved evidence: ${weak.join(', ')}.`;
      } else {
        status = 'gap';
        note = skills.some((s) => s.strength === 'pending')
          ? 'Only unreviewed evidence; review it with "careerpilot review".'
          : 'No matching skill or evidence in your profile.';
      }
      return {
        requirementId: r.id,
        kind: r.kind,
        line: r.line,
        text: r.text,
        status,
        skills,
        note,
      };
    });
  const counts: Record<MatchStatus, number> = { strong: 0, partial: 0, gap: 0, unknown: 0 };
  for (const r of requirements) counts[r.status]++;
  const mustSkills = new Set(
    analysis.requirements.filter((r) => r.kind === 'must').flatMap((r) => r.skills),
  );
  return {
    requirements,
    counts,
    technologies: analysis.technologies.map((skillId) => ({
      skillId,
      strength: strengths.get(skillId) ?? 'none',
      required: mustSkills.has(skillId),
    })),
    note: 'Fit only. Work-location eligibility, sponsorship and relocation are not checked in this version.',
  };
}

/** Relevance weight of each skill for this job: must-have 3, nice-to-have 1, mentioned 1. */
export function jobSkillWeights(analysis: JobAnalysis): Map<string, number> {
  const w = new Map<string, number>();
  for (const id of analysis.technologies) w.set(id, 1);
  for (const r of analysis.requirements) {
    for (const id of r.skills) {
      const add = r.kind === 'must' ? 3 : r.kind === 'responsibility' ? 2 : 1;
      w.set(id, Math.max(w.get(id) ?? 0, add));
    }
  }
  return w;
}
