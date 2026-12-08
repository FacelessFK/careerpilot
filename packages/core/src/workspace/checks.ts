import type { Locale } from '../i18n.js';
import { claimsOf, type Claim, type ResumeDocument, type WorkspaceContent } from './document.js';
import { usableSkillIds, type FactSet, type ResumeFact } from './facts.js';
import { detectTechnologies, extractNumbers, technologyIds } from './signals.js';

/**
 * Truthfulness and consistency checks. All deterministic; no AI involved.
 *
 * Errors block approval (and block saving an AI host draft). Warnings are shown to the user in
 * review and may be accepted.
 */
export type CheckSeverity = 'error' | 'warning';

export interface CheckIssue {
  severity: CheckSeverity;
  code: string;
  /** Where in the document, for example "experience[0].bullets[1]". */
  path: string | null;
  message: string;
  refs?: string[];
}

export interface CheckReport {
  errors: number;
  warnings: number;
  issues: CheckIssue[];
}

export function report(issues: CheckIssue[]): CheckReport {
  return {
    errors: issues.filter((i) => i.severity === 'error').length,
    warnings: issues.filter((i) => i.severity === 'warning').length,
    issues,
  };
}

export function mergeReports(...reports: CheckReport[]): CheckReport {
  return report(reports.flatMap((r) => r.issues));
}

export interface JobContext {
  id: string;
  text: string;
}

export interface ValidateOptions {
  /** True for drafts from an AI host: facts hidden from hosts may not be cited. */
  host: boolean;
  /** The job a cover letter may cite as "job:<id>". */
  job?: JobContext | null;
}

export const MAX_CLAIM_LENGTH = 600;

/** Differences in numbers and technologies between two texts that should say the same thing. */
export function compareSignals(
  a: string,
  b: string,
  extra: FactSet['customSkills'] = [],
): { onlyInA: string[]; onlyInB: string[]; techOnlyInA: string[]; techOnlyInB: string[] } {
  const na = new Set(extractNumbers(a));
  const nb = new Set(extractNumbers(b));
  const ta = new Set(technologyIds(a, extra));
  const tb = new Set(technologyIds(b, extra));
  return {
    onlyInA: [...na].filter((n) => !nb.has(n)),
    onlyInB: [...nb].filter((n) => !na.has(n)),
    techOnlyInA: [...ta].filter((t) => !tb.has(t)),
    techOnlyInB: [...tb].filter((t) => !ta.has(t)),
  };
}

function disagreement(fact: ResumeFact, extra: FactSet['customSkills']): string | null {
  const en = fact.text.en;
  const fa = fact.text.fa;
  if (!en || !fa) return null;
  const d = compareSignals(en, fa, extra);
  const parts: string[] = [];
  if (d.onlyInA.length) parts.push(`numbers only in English: ${d.onlyInA.join(', ')}`);
  if (d.onlyInB.length) parts.push(`numbers only in Persian: ${d.onlyInB.join(', ')}`);
  if (d.techOnlyInA.length) parts.push(`technologies only in English: ${d.techOnlyInA.join(', ')}`);
  if (d.techOnlyInB.length) parts.push(`technologies only in Persian: ${d.techOnlyInB.join(', ')}`);
  return parts.length ? parts.join('; ') : null;
}

/**
 * Cross-language check of the master profile: every text that exists in English and Persian
 * must carry the same numbers and technologies, and no translation may be out of date.
 * `locales` are the languages the user wants resumes in; a missing translation is a warning.
 */
export function checkProfileLanguages(set: FactSet, locales: readonly Locale[]): CheckReport {
  const issues: CheckIssue[] = [];
  for (const fact of set.facts) {
    if (!Object.keys(fact.text).length || fact.kind === 'skill' || fact.kind === 'evidence') {
      continue;
    }
    if (fact.staleLocales.length) {
      issues.push({
        severity: 'error',
        code: 'TRANSLATION_STALE',
        path: null,
        refs: [fact.ref],
        message: `${describeFact(fact)}: the ${fact.staleLocales.map(localeName).join(' and ')} text is out of date compared with the other language. Update it with "careerpilot text set ... --translation-of".`,
      });
    }
    const d = disagreement(fact, set.customSkills);
    if (d) {
      issues.push({
        severity: 'error',
        code: 'LANGUAGES_DISAGREE',
        path: null,
        refs: [fact.ref],
        message: `${describeFact(fact)}: English and Persian disagree (${d}).`,
      });
    }
    for (const l of locales) {
      if (!fact.text[l]) {
        issues.push({
          severity: 'warning',
          code: 'MISSING_TRANSLATION',
          path: null,
          refs: [fact.ref],
          message: `${describeFact(fact)} has no ${localeName(l)} text; a ${localeName(l)} resume would show the other language.`,
        });
      }
    }
  }
  return report(issues);
}

export function localeName(l: Locale): string {
  return l === 'fa' ? 'Persian' : 'English';
}

export function describeFact(f: ResumeFact): string {
  const v = f.values;
  switch (f.kind) {
    case 'experience':
      return `Position "${String(v['title'])} at ${String(v['employerName'])}"`;
    case 'education':
      return `Education "${String(v['institution'])}"`;
    case 'skill':
      return `Skill "${f.text.en ?? f.ref}"`;
    case 'language':
      return `Language "${String(v['languageCode'])}"`;
    case 'evidence':
      return `Evidence "${String(v['subject'])}"`;
    case 'contact':
      return 'Contact details';
    default: {
      const t = f.text.en ?? f.text.fa ?? '';
      return `${f.kind.replace(/_/g, ' ')} "${t.length > 50 ? t.slice(0, 49) + '…' : t}"`;
    }
  }
}

function checkClaim(
  path: string,
  claim: Claim,
  doc: WorkspaceContent,
  set: FactSet,
  opts: ValidateOptions,
  experienceId: string | null,
): CheckIssue[] {
  const issues: CheckIssue[] = [];
  const err = (code: string, message: string, refs?: string[]) =>
    issues.push({ severity: 'error', code, path, message, ...(refs ? { refs } : {}) });
  const warn = (code: string, message: string, refs?: string[]) =>
    issues.push({ severity: 'warning', code, path, message, ...(refs ? { refs } : {}) });
  const text = claim.text.trim();
  if (!text) err('EMPTY_CLAIM', 'Empty text.');
  if (text.length > MAX_CLAIM_LENGTH) {
    err('CLAIM_TOO_LONG', `Longer than ${MAX_CLAIM_LENGTH} characters.`);
  }
  const techs = detectTechnologies(text, set.customSkills);
  const numbers = [...new Set(extractNumbers(text))];

  if (claim.kind === 'courtesy') {
    if (doc.kind !== 'cover_letter') {
      err('COURTESY_NOT_ALLOWED', 'Every resume sentence needs a source.');
    }
    if (claim.sources.length) err('COURTESY_WITH_SOURCES', 'Courtesy sentences cite nothing.');
    if (numbers.length) {
      err(
        'COURTESY_HAS_NUMBERS',
        `Courtesy sentences may not contain numbers (${numbers.join(', ')}).`,
      );
    }
    for (const t of techs) {
      (t.ambiguous ? warn : err)(
        'COURTESY_HAS_TECHNOLOGY',
        `Courtesy sentences may not name technologies (${t.skillId}).`,
      );
    }
    return issues;
  }

  if (!claim.sources.length) {
    err(
      'NO_SOURCE',
      'This claim cites no fact. Every claim must come from your profile or approved evidence.',
    );
    return issues;
  }
  const allowedNumbers = new Set<string>();
  const allowedTech = new Set<string>();
  // Numbers and technologies that only the job posting backs. A sentence may say what the job
  // asks for ("Your team uses Kafka"), but never present it as something about the candidate.
  const jobNumbers = new Set<string>();
  const jobTech = new Set<string>();
  const cited: ResumeFact[] = [];
  for (const ref of claim.sources) {
    if (ref.startsWith('job:')) {
      if (doc.kind !== 'cover_letter' || !opts.job || ref !== `job:${opts.job.id}`) {
        err('UNKNOWN_SOURCE', `"${ref}" is not a source this document may cite.`, [ref]);
        continue;
      }
      extractNumbers(opts.job.text).forEach((n) => jobNumbers.add(n));
      technologyIds(opts.job.text, set.customSkills).forEach((t) => jobTech.add(t));
      continue;
    }
    const fact = set.byRef.get(ref);
    if (!fact) {
      err('UNKNOWN_FACT', `"${ref}" is not an approved fact in your profile or evidence bank.`, [
        ref,
      ]);
      continue;
    }
    if (opts.host && !fact.hostVisible) {
      err('FACT_NOT_SHARED', `"${ref}" comes from a project you have not shared with AI hosts.`, [
        ref,
      ]);
      continue;
    }
    cited.push(fact);
    fact.numbers.forEach((n) => allowedNumbers.add(n));
    fact.technologies.forEach((t) => allowedTech.add(t));
  }
  const citesJob = claim.sources.some((s) => s.startsWith('job:'));
  if (!cited.length && !citesJob) return issues;
  // Job details are allowed only in a sentence that cites nothing else and is not about "me".
  const aboutJobOnly = citesJob && !cited.length && !speaksAboutSelf(claim.text);
  if (citesJob && !cited.length && speaksAboutSelf(claim.text)) {
    warn(
      'JOB_SOURCE_ABOUT_YOU',
      'This sentence speaks about you but cites only the job posting. Make sure it claims nothing about your experience or skills; cite a profile fact for that.',
      claim.sources,
    );
  }

  const badNumbers = numbers.filter(
    (n) => !allowedNumbers.has(n) && !(aboutJobOnly && jobNumbers.has(n)),
  );
  if (badNumbers.length) {
    err(
      'NUMBER_NOT_IN_SOURCES',
      jobOnly(badNumbers, jobNumbers)
        ? `Contains ${badNumbers.join(', ')}, which only the job posting mentions. A sentence about you may only use numbers from your profile.`
        : `Contains ${badNumbers.join(', ')}, which the cited facts do not contain. Numbers and metrics must come from your profile.`,
      claim.sources,
    );
  }
  for (const t of techs) {
    if (allowedTech.has(t.skillId)) continue;
    if (aboutJobOnly && jobTech.has(t.skillId)) continue;
    if (jobTech.has(t.skillId) && !t.ambiguous) {
      err(
        'TECHNOLOGY_NOT_IN_SOURCES',
        `Names ${t.skillId}, which only the job posting mentions. It may appear in a sentence about the job, not in one about you.`,
        claim.sources,
      );
      continue;
    }
    (t.ambiguous ? warn : err)(
      'TECHNOLOGY_NOT_IN_SOURCES',
      `Names ${t.skillId}, which the cited facts do not mention.${t.ambiguous ? ' (This word is also an ordinary word; check it.)' : ''}`,
      claim.sources,
    );
  }
  for (const fact of cited) {
    if (fact.staleLocales.length) {
      err(
        'SOURCE_TRANSLATION_STALE',
        `${describeFact(fact)}: its ${fact.staleLocales.map(localeName).join(' and ')} text is out of date. Update the translation first.`,
        [fact.ref],
      );
    }
    const d = disagreement(fact, set.customSkills);
    if (d) {
      err(
        'SOURCE_LANGUAGES_DISAGREE',
        `${describeFact(fact)}: English and Persian disagree (${d}).`,
        [fact.ref],
      );
    }
    if (experienceId !== null && fact.experienceId !== null && fact.experienceId !== experienceId) {
      err(
        'WRONG_POSITION',
        `${describeFact(fact)} belongs to another position. A bullet may only use facts from its own position.`,
        [fact.ref],
      );
    }
    if (experienceId !== null && fact.kind === 'evidence') {
      warn(
        'PROJECT_EVIDENCE_UNDER_POSITION',
        `${describeFact(fact)} comes from a project, not from this employer. Make sure the bullet does not imply it was done there.`,
        [fact.ref],
      );
    }
  }
  if (doc.locale === 'fa' && cited.length && cited.every((f) => !f.text.fa && f.text.en)) {
    // Not an error: the draft may translate, and the number/technology checks still apply.
    warn(
      'TRANSLATED_FROM_ENGLISH',
      'The cited facts exist only in English; check that this Persian text says the same thing.',
      claim.sources,
    );
  }
  return issues;
}

function jobOnly(values: string[], job: Set<string>): boolean {
  return values.every((v) => job.has(v));
}

const SELF_EN = /\b(?:I|I'm|I've|I'd|I'll|my|me|mine|myself)\b/i;
const SELF_FA = /(?:^|[\s،.])(?:من|اینجانب|بنده)(?=$|[\s،.])|م[.،!]?$/u;

/** Whether a sentence talks about the writer ("I have...", "my...", "من..."). */
export function speaksAboutSelf(text: string): boolean {
  return SELF_EN.test(text) || SELF_FA.test(text.trim());
}

function sameValue(a: unknown, b: unknown): boolean {
  return (a ?? null) === (b ?? null);
}

/** Checks copied facts against the current master profile and every claim against its sources. */
export function validateDocument(
  doc: WorkspaceContent,
  set: FactSet,
  opts: ValidateOptions,
): CheckReport {
  const issues: CheckIssue[] = [];
  const contact = set.byRef.get('contact');
  if (!contact) {
    issues.push({
      severity: 'error',
      code: 'NO_PROFILE',
      path: 'contact',
      message: 'Create your profile first (careerpilot profile set --name ...).',
    });
  } else {
    const v = contact.values;
    const c = doc.contact;
    if (
      !sameValue(c.fullName, v['fullName']) ||
      !sameValue(c.email, v['email']) ||
      !sameValue(c.phone, v['phone']) ||
      !sameValue(c.city, v['city']) ||
      !sameValue(c.countryCode, v['countryCode']) ||
      JSON.stringify(c.links) !== v['links']
    ) {
      issues.push({
        severity: 'error',
        code: 'FACT_MISMATCH',
        path: 'contact',
        refs: ['contact'],
        message: 'Contact details differ from your profile. Create a new version.',
      });
    }
  }
  const claimIssues = (path: string, claim: Claim, experienceId: string | null) =>
    issues.push(...checkClaim(path, claim, doc, set, opts, experienceId));

  if (doc.kind === 'cover_letter') {
    for (const field of ['greeting', 'closing'] as const) {
      const t = doc[field];
      if (!t.trim() || t.length > 300) {
        issues.push({
          severity: 'error',
          code: 'BAD_TEXT',
          path: field,
          message: 'Required, at most 300 characters.',
        });
      }
      if (
        extractNumbers(t).length ||
        detectTechnologies(t, set.customSkills).some((x) => !x.ambiguous)
      ) {
        issues.push({
          severity: 'error',
          code: 'COURTESY_HAS_FACTS',
          path: field,
          message: 'Greeting and closing may not contain numbers or technologies.',
        });
      }
    }
    if (!doc.paragraphs.length) {
      issues.push({
        severity: 'error',
        code: 'EMPTY_LETTER',
        path: 'paragraphs',
        message: 'No paragraphs.',
      });
    }
    for (const { path, claim } of claimsOf(doc)) claimIssues(path, claim, null);
    return report(issues);
  }

  if (doc.headline) claimIssues('headline', doc.headline, null);
  doc.summary.forEach((c, i) => claimIssues(`summary[${i}]`, c, null));
  doc.achievements.forEach((c, i) => claimIssues(`achievements[${i}]`, c, null));
  const seenExp = new Set<string>();
  doc.experience.forEach((e, i) => {
    const path = `experience[${i}]`;
    const fact = set.byRef.get(`experience:${e.experienceId}`);
    if (seenExp.has(e.experienceId)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE',
        path,
        message: 'Position listed twice.',
      });
    }
    seenExp.add(e.experienceId);
    if (!fact) {
      issues.push({
        severity: 'error',
        code: 'UNKNOWN_FACT',
        path,
        refs: [`experience:${e.experienceId}`],
        message: 'This position is not in your profile.',
      });
    } else {
      const v = fact.values;
      const fields = [
        'employerName',
        'title',
        'employmentType',
        'startDate',
        'endDate',
        'current',
        'city',
        'countryCode',
        'arrangement',
      ] as const;
      const diff = fields.filter((f) => !sameValue(e[f], v[f]));
      if (diff.length) {
        issues.push({
          severity: 'error',
          code: 'FACT_MISMATCH',
          path,
          refs: [fact.ref],
          message: `${describeFact(fact)}: ${diff.join(', ')} differ from your profile. Employer, title and dates always come from your profile.`,
        });
      }
    }
    e.bullets.forEach((c, j) => claimIssues(`${path}.bullets[${j}]`, c, e.experienceId));
  });
  doc.education.forEach((e, i) => {
    const path = `education[${i}]`;
    const fact = set.byRef.get(`education:${e.educationId}`);
    if (!fact) {
      issues.push({
        severity: 'error',
        code: 'UNKNOWN_FACT',
        path,
        refs: [`education:${e.educationId}`],
        message: 'This education entry is not in your profile.',
      });
    } else {
      const fields = ['institution', 'degree', 'fieldOfStudy', 'startDate', 'endDate'] as const;
      const diff = fields.filter((f) => !sameValue(e[f], fact.values[f]));
      if (diff.length) {
        issues.push({
          severity: 'error',
          code: 'FACT_MISMATCH',
          path,
          refs: [fact.ref],
          message: `${describeFact(fact)}: ${diff.join(', ')} differ from your profile.`,
        });
      }
    }
    e.bullets.forEach((c, j) => claimIssues(`${path}.bullets[${j}]`, c, null));
  });
  doc.projects.forEach((p, i) => {
    p.bullets.forEach((c, j) => {
      claimIssues(`projects[${i}].bullets[${j}]`, c, null);
      for (const ref of c.sources) {
        const f = set.byRef.get(ref);
        if (f?.kind === 'evidence' && f.projectId !== p.projectId) {
          issues.push({
            severity: 'error',
            code: 'WRONG_PROJECT',
            path: `projects[${i}].bullets[${j}]`,
            refs: [ref],
            message: `${describeFact(f)} comes from another project.`,
          });
        }
      }
    });
  });
  const usable = usableSkillIds(set, opts.host);
  const seenSkills = new Set<string>();
  doc.skills.forEach((s, i) => {
    if (seenSkills.has(s.skillId)) {
      issues.push({
        severity: 'error',
        code: 'DUPLICATE',
        path: `skills[${i}]`,
        message: 'Skill listed twice.',
      });
    }
    seenSkills.add(s.skillId);
    if (!usable.has(s.skillId)) {
      issues.push({
        severity: 'error',
        code: 'SKILL_NOT_APPROVED',
        path: `skills[${i}]`,
        message: `${s.name} is not in your skills and has no approved evidence.`,
      });
    }
    for (const ref of s.sources) {
      if (!set.byRef.has(ref)) {
        issues.push({
          severity: 'error',
          code: 'UNKNOWN_FACT',
          path: `skills[${i}]`,
          refs: [ref],
          message: `"${ref}" is not an approved fact.`,
        });
      }
    }
  });
  doc.languages.forEach((l, i) => {
    const fact = set.byRef.get(`language:${l.languageCode}`);
    if (!fact || fact.values['proficiency'] !== l.proficiency) {
      issues.push({
        severity: 'error',
        code: fact ? 'FACT_MISMATCH' : 'UNKNOWN_FACT',
        path: `languages[${i}]`,
        refs: [`language:${l.languageCode}`],
        message: `Language ${l.languageCode} does not match your profile.`,
      });
    }
  });
  return report(issues);
}

/**
 * Compares two versions in different languages that should hold the same facts (for example
 * the English and Persian tailored resume for one job). Different positions, education, skills
 * or languages are errors; a claim whose sources appear in only one version is a warning; claims
 * with the same sources must carry the same numbers and technologies.
 */
export function compareCounterparts(
  a: WorkspaceContent,
  b: WorkspaceContent,
  set: FactSet,
): CheckReport {
  const issues: CheckIssue[] = [];
  const la = localeName(a.locale);
  const lb = localeName(b.locale);
  if (a.kind === 'resume' && b.kind === 'resume') {
    const sets: [string, (d: ResumeDocument) => string[]][] = [
      ['positions', (d) => d.experience.map((e) => e.experienceId)],
      ['education entries', (d) => d.education.map((e) => e.educationId)],
      ['skills', (d) => d.skills.map((s) => s.skillId)],
      ['languages', (d) => d.languages.map((l) => `${l.languageCode}:${l.proficiency}`)],
      ['projects', (d) => d.projects.map((p) => p.projectId)],
    ];
    for (const [name, pick] of sets) {
      const xa = new Set(pick(a));
      const xb = new Set(pick(b));
      const onlyA = [...xa].filter((x) => !xb.has(x));
      const onlyB = [...xb].filter((x) => !xa.has(x));
      if (onlyA.length || onlyB.length) {
        issues.push({
          severity: 'error',
          code: 'COUNTERPART_FACTS_DIFFER',
          path: null,
          message: `The ${la} and ${lb} versions list different ${name}${onlyA.length ? ` (only in ${la}: ${onlyA.length})` : ''}${onlyB.length ? ` (only in ${lb}: ${onlyB.length})` : ''}.`,
        });
      }
    }
  }
  const key = (c: Claim) => [...c.sources].sort().join('|');
  const group = (d: WorkspaceContent) => {
    const m = new Map<string, Claim[]>();
    for (const { claim } of claimsOf(d)) {
      if (claim.kind === 'courtesy') continue;
      const k = key(claim);
      m.set(k, [...(m.get(k) ?? []), claim]);
    }
    return m;
  };
  const ga = group(a);
  const gb = group(b);
  for (const [k, claimsA] of ga) {
    const claimsB = gb.get(k);
    if (!claimsB) {
      issues.push({
        severity: 'warning',
        code: 'COUNTERPART_CLAIM_MISSING',
        path: null,
        refs: k.split('|'),
        message: `A ${la} claim ("${short(claimsA[0]?.text ?? '')}") has no ${lb} counterpart citing the same facts.`,
      });
      continue;
    }
    const textA = claimsA.map((c) => c.text).join(' ');
    const textB = claimsB.map((c) => c.text).join(' ');
    const d = compareSignals(textA, textB, set.customSkills);
    const parts: string[] = [];
    if (d.onlyInA.length) parts.push(`numbers only in ${la}: ${d.onlyInA.join(', ')}`);
    if (d.onlyInB.length) parts.push(`numbers only in ${lb}: ${d.onlyInB.join(', ')}`);
    if (d.techOnlyInA.length) parts.push(`technologies only in ${la}: ${d.techOnlyInA.join(', ')}`);
    if (d.techOnlyInB.length) parts.push(`technologies only in ${lb}: ${d.techOnlyInB.join(', ')}`);
    if (parts.length) {
      issues.push({
        severity: 'error',
        code: 'COUNTERPART_DISAGREES',
        path: null,
        refs: k.split('|'),
        message: `"${short(textA)}" and its ${lb} counterpart disagree (${parts.join('; ')}).`,
      });
    }
  }
  for (const [k, claimsB] of gb) {
    if (!ga.has(k)) {
      issues.push({
        severity: 'warning',
        code: 'COUNTERPART_CLAIM_MISSING',
        path: null,
        refs: k.split('|'),
        message: `A ${lb} claim ("${short(claimsB[0]?.text ?? '')}") has no ${la} counterpart citing the same facts.`,
      });
    }
  }
  return report(issues);
}

function short(t: string): string {
  return t.length > 60 ? t.slice(0, 59) + '…' : t;
}
