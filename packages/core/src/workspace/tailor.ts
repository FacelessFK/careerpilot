import { z } from 'zod';
import { CareerPilotError } from '../errors.js';
import { directionOf, type Locale } from '../i18n.js';
import { resolveSkill } from '../skills.js';
import {
  claimsOf,
  RESUME_SECTIONS_ORDER,
  type Claim,
  type CoverLetterDocument,
  type ResumeDocument,
  type WorkspaceContent,
} from './document.js';
import type { FactSet } from './facts.js';
import { jobSkillWeights, type JobAnalysis, type JobPosting } from './jobs.js';
import {
  buildMasterResume,
  contactFrom,
  educationItem,
  experienceItem,
  factText,
  numberClaims,
  skillItems,
} from './master.js';
import { technologyIds } from './signals.js';

/** What changed between the master resume and a tailored version, computed by CareerPilot. */
export interface ChangeSummary {
  emphasized: { item: string; reason: string }[];
  modified: { claimId: string; before: string | null; after: string; sources: string[] }[];
  added: { claimId: string; text: string; sources: string[] }[];
  omitted: { item: string; reason: string }[];
  requirements: { covered: string[]; notCovered: string[] } | null;
  /** Free text written by the AI host, if any. Shown labelled as the host's explanation. */
  hostNotes: string | null;
}

const MAX_BULLETS_PER_POSITION = 6;
const MAX_SKILLS = 18;

function relevance(claim: Claim, set: FactSet, weights: Map<string, number>): number {
  const techs = new Set<string>(technologyIds(claim.text, set.customSkills));
  for (const ref of claim.sources) set.byRef.get(ref)?.technologies.forEach((t) => techs.add(t));
  let score = 0;
  for (const t of techs) score += weights.get(t) ?? 0;
  return score;
}

function stableSortBy<T>(items: T[], score: (t: T) => number): T[] {
  return items
    .map((item, index) => ({ item, index, s: score(item) }))
    .sort((a, b) => b.s - a.s || a.index - b.index)
    .map((x) => x.item);
}

/**
 * A tailored resume without AI: the master resume's own facts, verbatim, reordered by relevance
 * to the job; low-relevance bullets and skills beyond a limit are omitted. Nothing is reworded,
 * so nothing can be invented. An AI host can produce a reworded draft instead (propose_resume_draft).
 */
export function tailorResume(set: FactSet, locale: Locale, job: JobPosting): ResumeDocument {
  const master = buildMasterResume(set, locale);
  if (!master) throw new CareerPilotError('INVALID_STATE', 'Create your profile first.');
  const weights = jobSkillWeights(job.analysis);
  const doc = JSON.parse(JSON.stringify(master)) as ResumeDocument;
  doc.experience = doc.experience.map((e) => ({
    ...e,
    bullets: stableSortBy(e.bullets, (c) => relevance(c, set, weights)).slice(
      0,
      MAX_BULLETS_PER_POSITION,
    ),
  }));
  doc.achievements = stableSortBy(doc.achievements, (c) => relevance(c, set, weights));
  const sortedSkills = stableSortBy(doc.skills, (s) => weights.get(s.skillId) ?? 0);
  doc.skills = sortedSkills.filter((s, i) => i < MAX_SKILLS || (weights.get(s.skillId) ?? 0) > 0);
  const matching = doc.skills.filter((s) => (weights.get(s.skillId) ?? 0) > 0).length;
  if (matching >= 3) {
    // Lead with skills when the job asks for several of them.
    doc.sectionOrder = [
      'summary',
      'skills',
      ...RESUME_SECTIONS_ORDER.filter((s) => s !== 'summary' && s !== 'skills'),
    ];
  }
  return numberClaims(doc);
}

const claimInput = z.strictObject({
  text: z.string().trim().min(1).max(600),
  sources: z.array(z.string().min(1).max(120)).max(12),
});

/** The shape an AI host sends to propose_resume_draft. Facts it cannot change are not accepted. */
export const hostResumeDraftSchema = z.strictObject({
  headline: claimInput.nullable().optional(),
  summary: z.array(claimInput).max(6).optional(),
  experience: z
    .array(
      z.strictObject({
        experienceId: z.string().min(1).max(80),
        bullets: z.array(claimInput).max(10),
      }),
    )
    .max(30),
  projects: z
    .array(
      z.strictObject({
        project: z.string().min(1).max(200).describe('Registered project id or name'),
        bullets: z.array(claimInput).min(1).max(6),
      }),
    )
    .max(8)
    .optional(),
  skills: z.array(z.string().min(1).max(80)).max(40),
  education: z
    .array(
      z.strictObject({
        educationId: z.string().min(1).max(80),
        bullets: z.array(claimInput).max(4).optional(),
      }),
    )
    .max(10)
    .optional(),
  languages: z.array(z.string().min(2).max(10)).max(10).optional(),
  achievements: z.array(claimInput).max(10).optional(),
  sectionOrder: z.array(z.enum(RESUME_SECTIONS_ORDER)).max(7).optional(),
});
export type HostResumeDraft = z.output<typeof hostResumeDraftSchema>;

/**
 * Builds a resume from a host draft. Employer, title, dates, institution, degree and language
 * levels are copied from the profile; unknown ids are kept so validation reports them.
 */
export function resumeFromHostDraft(
  draft: HostResumeDraft,
  set: FactSet,
  locale: Locale,
): ResumeDocument {
  const contact = contactFrom(set);
  if (!contact) throw new CareerPilotError('INVALID_STATE', 'The user has no profile yet.');
  const claim = (c: { text: string; sources: string[] }): Claim => ({
    id: '',
    text: c.text,
    sources: [...new Set(c.sources)],
  });
  const missing: string[] = [];
  const experience = draft.experience.map((e) => {
    const fact = set.byRef.get(`experience:${e.experienceId}`);
    if (!fact) {
      missing.push(`experience ${e.experienceId}`);
      return null;
    }
    return experienceItem(fact, e.bullets.map(claim));
  });
  const education = (draft.education ?? []).map((e) => {
    const fact = set.byRef.get(`education:${e.educationId}`);
    if (!fact) {
      missing.push(`education ${e.educationId}`);
      return null;
    }
    return educationItem(fact, (e.bullets ?? []).map(claim));
  });
  const available = new Map(skillItems(set, locale, true).map((s) => [s.skillId, s]));
  const skills = draft.skills.map((name) => {
    const id = available.has(name) ? name : resolveSkill(name).skillId;
    return available.get(id) ?? { skillId: id, name, sources: [] };
  });
  const projects = (draft.projects ?? []).map((p) => {
    const evidence = set.facts.find(
      (f) =>
        f.kind === 'evidence' &&
        f.hostVisible &&
        f.projectId !== null &&
        (f.projectId === p.project ||
          String(f.values['project']).toLowerCase() === p.project.toLowerCase()),
    );
    if (!evidence?.projectId) {
      missing.push(`project ${p.project} (no approved, shared evidence)`);
      return null;
    }
    return {
      projectId: evidence.projectId,
      name: String(evidence.values['project']),
      bullets: p.bullets.map(claim),
    };
  });
  const languages = (draft.languages ?? []).map((code) => {
    const fact = set.byRef.get(`language:${code}`);
    if (!fact) {
      missing.push(`language ${code}`);
      return null;
    }
    return { languageCode: code, proficiency: String(fact.values['proficiency']) };
  });
  if (missing.length) {
    throw new CareerPilotError(
      'VALIDATION',
      `Not in the user's profile: ${missing.join(', ')}. Use ids from get_tailoring_context.`,
      missing,
    );
  }
  const order = draft.sectionOrder?.length
    ? [...new Set([...draft.sectionOrder, ...RESUME_SECTIONS_ORDER])]
    : [...RESUME_SECTIONS_ORDER];
  return numberClaims({
    kind: 'resume',
    locale,
    direction: directionOf(locale),
    contact,
    headline: draft.headline ? claim(draft.headline) : null,
    summary: (draft.summary ?? []).map(claim),
    experience: experience.filter((x) => x !== null),
    projects: projects.filter((x) => x !== null),
    skills,
    education: education.filter((x) => x !== null),
    languages: languages.filter((x) => x !== null),
    achievements: (draft.achievements ?? []).map(claim),
    sectionOrder: order,
  });
}

/** Cover letter shape an AI host sends to propose_cover_letter_draft. */
export const hostCoverLetterSchema = z.strictObject({
  greeting: z.string().trim().min(1).max(300),
  paragraphs: z
    .array(
      z
        .array(
          z.strictObject({
            text: z.string().trim().min(1).max(600),
            sources: z.array(z.string().min(1).max(120)).max(12),
            kind: z.enum(['fact', 'courtesy']).optional(),
          }),
        )
        .min(1)
        .max(8),
    )
    .min(1)
    .max(6),
  closing: z.string().trim().min(1).max(300),
});
export type HostCoverLetter = z.output<typeof hostCoverLetterSchema>;

export function coverLetterFromHost(
  input: HostCoverLetter,
  set: FactSet,
  locale: Locale,
  job: JobPosting,
): CoverLetterDocument {
  const contact = contactFrom(set);
  if (!contact) throw new CareerPilotError('INVALID_STATE', 'The user has no profile yet.');
  return numberClaims({
    kind: 'cover_letter',
    locale,
    direction: directionOf(locale),
    contact,
    recipient: { company: job.company, jobTitle: job.title },
    greeting: input.greeting,
    paragraphs: input.paragraphs.map((p) =>
      p.map((c) => ({
        id: '',
        text: c.text,
        sources: [...new Set(c.sources)],
        ...(c.kind === 'courtesy' ? { kind: 'courtesy' as const } : {}),
      })),
    ),
    closing: input.closing,
  });
}

/**
 * A plain cover letter without AI, made only of the job's own title and company, the user's
 * headline and their most relevant achievements, verbatim.
 */
export function templateCoverLetter(
  set: FactSet,
  locale: Locale,
  job: JobPosting,
): CoverLetterDocument {
  const contact = contactFrom(set);
  if (!contact) throw new CareerPilotError('INVALID_STATE', 'Create your profile first.');
  const weights = jobSkillWeights(job.analysis);
  const fa = locale === 'fa';
  const title = job.title ?? (fa ? 'این موقعیت' : 'this position');
  const company = job.company;
  const intro: Claim = {
    id: '',
    text: fa
      ? `درخواست همکاری برای موقعیت ${title}${company ? ` در ${company}` : ''}.`
      : `This is an application for the ${title} position${company ? ` at ${company}` : ''}.`,
    sources: [`job:${job.id}`],
  };
  const p1: Claim[] = [intro];
  const headline = set.byRef.get('headline');
  const headlineText = headline ? factText(headline, locale) : null;
  if (headline && headlineText) {
    p1.push({
      id: '',
      text: fa ? `به طور خلاصه: ${headlineText}` : `In short: ${headlineText}`,
      sources: [headline.ref],
    });
  }
  const matchingSkills = skillItems(set, locale)
    .filter((s) => (weights.get(s.skillId) ?? 0) > 0)
    .sort((a, b) => (weights.get(b.skillId) ?? 0) - (weights.get(a.skillId) ?? 0))
    .slice(0, 6);
  const p2: Claim[] = [];
  if (matchingSkills.length) {
    const list = matchingSkills.map((s) => s.name).join(fa ? '، ' : ', ');
    p2.push({
      id: '',
      text: fa
        ? `مهارت‌های من که در این آگهی خواسته شده‌اند: ${list}.`
        : `Skills from my profile that this role asks for: ${list}.`,
      sources: matchingSkills.flatMap((s) => s.sources),
    });
  }
  const achievements = set.facts
    .filter((f) => f.kind === 'achievement' && factText(f, locale))
    .map((f) => ({
      f,
      score: f.technologies.reduce((sum, t) => sum + (weights.get(t) ?? 0), 0),
    }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 2);
  for (const { f } of achievements) {
    p2.push({ id: '', text: factText(f, locale) ?? '', sources: [f.ref] });
  }
  const p3: Claim[] = [
    {
      id: '',
      kind: 'courtesy',
      sources: [],
      text: fa
        ? 'خوشحال می‌شوم درباره تناسب تجربه‌ام با این نقش گفت‌وگو کنیم.'
        : 'I would welcome the opportunity to discuss how my experience fits this role.',
    },
  ];
  return numberClaims({
    kind: 'cover_letter',
    locale,
    direction: directionOf(locale),
    contact,
    recipient: { company: job.company, jobTitle: job.title },
    greeting: fa
      ? 'با سلام و احترام،'
      : company
        ? `Dear ${company} hiring team,`
        : 'Dear hiring team,',
    paragraphs: [p1, ...(p2.length ? [p2] : []), p3],
    closing: fa ? `با احترام،\n${contact.fullName}` : `Kind regards,\n${contact.fullName}`,
  });
}

function claimKey(c: Claim): string {
  return [...c.sources].sort().join('|');
}

/**
 * Deterministic change summary between the master resume and a tailored version: what was
 * emphasized (moved up), modified (reworded), added (not in the master) and omitted.
 */
export function summarizeChanges(
  master: ResumeDocument,
  tailored: WorkspaceContent,
  set: FactSet,
  analysis: JobAnalysis | null,
  hostNotes: string | null,
): ChangeSummary {
  const summary: ChangeSummary = {
    emphasized: [],
    modified: [],
    added: [],
    omitted: [],
    requirements: null,
    hostNotes,
  };
  const weights = analysis ? jobSkillWeights(analysis) : new Map<string, number>();
  const masterClaims = new Map<string, Claim>();
  for (const { claim } of claimsOf(master)) masterClaims.set(claimKey(claim), claim);
  const usedKeys = new Set<string>();
  for (const { claim } of claimsOf(tailored)) {
    if (claim.kind === 'courtesy' || claim.sources.every((s) => s.startsWith('job:'))) continue;
    const key = claimKey(claim);
    usedKeys.add(key);
    // Also count each single source as used, so a claim combining facts does not list them as omitted.
    claim.sources.forEach((s) => usedKeys.add(s));
    const m = masterClaims.get(key);
    if (!m) {
      summary.added.push({ claimId: claim.id, text: claim.text, sources: claim.sources });
    } else if (m.text.trim() !== claim.text.trim()) {
      summary.modified.push({
        claimId: claim.id,
        before: m.text,
        after: claim.text,
        sources: claim.sources,
      });
    }
  }
  for (const [key, claim] of masterClaims) {
    if (!usedKeys.has(key)) {
      summary.omitted.push({
        item: `"${short(claim.text)}"`,
        reason: 'not included in this version',
      });
    }
  }
  if (tailored.kind !== 'resume') return summary;
  const tailoredExp = new Map(tailored.experience.map((e) => [e.experienceId, e]));
  for (const e of master.experience) {
    const t = tailoredExp.get(e.experienceId);
    if (!t) {
      summary.omitted.push({
        item: `Position ${e.title} at ${e.employerName}`,
        reason: 'left out of this version',
      });
      continue;
    }
    const first = t.bullets[0];
    const masterFirst = e.bullets[0];
    if (first && masterFirst && claimKey(first) !== claimKey(masterFirst)) {
      const techs = technologyIds(first.text, set.customSkills).filter((x) => weights.has(x));
      summary.emphasized.push({
        item: `"${short(first.text)}" moved to the top of ${e.title} at ${e.employerName}`,
        reason: techs.length
          ? `mentions ${techs.join(', ')}, named in the job`
          : 'more relevant to the job',
      });
    }
  }
  const tailoredSkills = tailored.skills.map((s) => s.skillId);
  const masterSkills = master.skills.map((s) => s.skillId);
  const omittedSkills = masterSkills.filter((s) => !tailoredSkills.includes(s));
  const named = omittedSkills.filter((id) => (weights.get(id) ?? 0) > 0);
  const unnamed = omittedSkills.filter((id) => (weights.get(id) ?? 0) === 0);
  if (named.length) {
    summary.omitted.push({
      item: `Skills: ${named.map((id) => skillName(master, id)).join(', ')}`,
      reason: 'not included in this version, although the job names them',
    });
  }
  if (unnamed.length) {
    summary.omitted.push({
      item: `Skills: ${unnamed.map((id) => skillName(master, id)).join(', ')}`,
      reason: analysis ? 'not named in the job' : 'not included',
    });
  }
  const lead = tailoredSkills
    .slice(0, 8)
    .filter((s, i) => (weights.get(s) ?? 0) > 0 && masterSkills.indexOf(s) > i);
  if (lead.length) {
    summary.emphasized.push({
      item: `Skills moved up: ${lead.map((id) => skillName(tailored, id)).join(', ')}`,
      reason: 'named in the job',
    });
  }
  const addedSkills = tailoredSkills.filter((s) => !masterSkills.includes(s));
  if (addedSkills.length) {
    summary.added.push({
      claimId: '',
      text: `Skills: ${addedSkills.map((id) => skillName(tailored, id)).join(', ')}`,
      sources: [],
    });
  }
  if (tailored.sectionOrder.join() !== master.sectionOrder.join()) {
    summary.emphasized.push({
      item: `Section order: ${tailored.sectionOrder.join(', ')}`,
      reason: 'puts the most relevant sections first',
    });
  }
  if (analysis) {
    const present = new Set<string>(tailoredSkills);
    for (const { claim } of claimsOf(tailored)) {
      technologyIds(claim.text, set.customSkills).forEach((t) => present.add(t));
    }
    const covered: string[] = [];
    const notCovered: string[] = [];
    for (const r of analysis.requirements) {
      if (r.kind === 'responsibility' || !r.skills.length) continue;
      (r.skills.some((s) => present.has(s)) ? covered : notCovered).push(r.text);
    }
    summary.requirements = { covered, notCovered };
  }
  return summary;
}

function short(t: string): string {
  return t.length > 70 ? t.slice(0, 69) + '…' : t;
}

function skillName(doc: ResumeDocument, skillId: string): string {
  return doc.skills.find((s) => s.skillId === skillId)?.name ?? skillId;
}
