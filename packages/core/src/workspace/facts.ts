import type { EvidenceItem } from '../evidence/model.js';
import { canonicalJson } from '../evidence/service.js';
import { LOCALES, type Locale } from '../i18n.js';
import type { ProjectFolder } from '../model.js';
import type { ProfileService } from '../profile-service.js';
import { extractNumbers, extractYears, technologyIds } from './signals.js';

/**
 * Resume facts: the only material a resume or cover letter may state about the candidate.
 *
 * Facts are built from the master profile (the single source of truth) and from evidence the
 * user approved. Text the user has not approved (for example a draft written by an AI host) is
 * not a fact. Each fact has a stable reference that claims cite, the approved text in each
 * language, its language-neutral values, and the numbers and technologies it contains, which
 * the claim checks compare against.
 */
export const FACT_KINDS = [
  'contact',
  'headline',
  'summary',
  'experience',
  'experience_description',
  'achievement',
  'education',
  'education_description',
  'skill',
  'language',
  'evidence',
] as const;
export type FactKind = (typeof FACT_KINDS)[number];

export interface ResumeFact {
  /** Stable reference cited by claims, for example "achievement:<id>". */
  ref: string;
  kind: FactKind;
  /** Approved text per language. Missing languages are absent. */
  text: Partial<Record<Locale, string>>;
  /** Languages whose text is out of date compared to another language. */
  staleLocales: Locale[];
  /** Language-neutral values (dates, names, metrics). */
  values: Record<string, string | number | boolean | null>;
  /** Normalized numbers a claim citing this fact may contain. */
  numbers: string[];
  /** Skill ids a claim citing this fact may name. */
  technologies: string[];
  /** The position this fact belongs to, when it belongs to one. */
  experienceId: string | null;
  /** The project this fact came from (evidence only). */
  projectId: string | null;
  /** False for evidence from projects the user has not shared with AI hosts. */
  hostVisible: boolean;
  /** Hash of text and values; a version records it so later profile edits are detected. */
  hash: string;
}

export interface FactSet {
  facts: ResumeFact[];
  byRef: Map<string, ResumeFact>;
  /** Custom skills from the profile, so technology detection also knows the user's own names. */
  customSkills: { skillId: string; names: string[] }[];
  /** Texts that exist but are not approved, so they cannot be used. */
  excludedDrafts: number;
}

export interface BuildFactsInput {
  profile: ProfileService;
  /** All evidence items; only approved, unchanged items become facts. */
  evidence: readonly EvidenceItem[];
  projects: readonly ProjectFolder[];
  hash: (text: string) => string;
}

function numbersOf(values: Record<string, unknown>, texts: string[]): string[] {
  const out = new Set<string>();
  for (const t of texts) for (const n of extractNumbers(t)) out.add(n);
  for (const v of Object.values(values)) {
    if (typeof v === 'number' && Number.isFinite(v)) {
      for (const n of extractNumbers(String(v))) out.add(n);
    } else if (typeof v === 'string' && /^\d{4}(-\d{2}(-\d{2})?)?$/.test(v)) {
      for (const y of extractYears(v)) out.add(y);
      // A date also allows its month and day ("March 2021" is written "2021-03").
      for (const part of v.split('-').slice(1)) out.add(String(Number(part)));
    }
  }
  return [...out].sort();
}

/** Builds the fact set from the master profile and approved evidence. */
export function buildFacts(input: BuildFactsInput): FactSet {
  const { profile, hash } = input;
  const texts = profile.listTexts();
  const customSkills = profile
    .listSkills()
    .filter((s) => s.skillId.startsWith('custom:'))
    .map((s) => ({ skillId: s.skillId, names: [s.nameEn, ...(s.nameFa ? [s.nameFa] : [])] }));
  let excludedDrafts = 0;
  const textOf = (entityType: string, entityId: string, field: string) => {
    const out: Partial<Record<Locale, string>> = {};
    const stale: Locale[] = [];
    for (const t of texts) {
      if (t.entityType !== entityType || t.entityId !== entityId || t.field !== field) continue;
      if (t.status !== 'approved') {
        excludedDrafts++;
        continue;
      }
      out[t.locale] = t.text;
      if (t.stale) stale.push(t.locale);
    }
    return { text: out, stale };
  };
  const facts: ResumeFact[] = [];
  const push = (
    f: Omit<ResumeFact, 'numbers' | 'technologies' | 'hash' | 'staleLocales'> & {
      staleLocales?: Locale[];
      extraTechnologies?: string[];
    },
  ) => {
    const allText = LOCALES.map((l) => f.text[l]).filter((t): t is string => !!t);
    const technologies = new Set<string>(f.extraTechnologies ?? []);
    for (const t of allText) for (const id of technologyIds(t, customSkills)) technologies.add(id);
    const { extraTechnologies: _x, ...rest } = f;
    const fact: ResumeFact = {
      ...rest,
      staleLocales: f.staleLocales ?? [],
      numbers: numbersOf(f.values, allText),
      technologies: [...technologies].sort(),
      hash: '',
    };
    fact.hash = hash(canonicalJson({ ref: fact.ref, text: fact.text, values: fact.values }));
    facts.push(fact);
  };
  const base = { experienceId: null, projectId: null, hostVisible: true };

  const p = profile.getProfile();
  if (p) {
    push({
      ...base,
      ref: 'contact',
      kind: 'contact',
      text: {},
      values: {
        fullName: p.fullName,
        email: p.email,
        phone: p.phone,
        city: p.city,
        countryCode: p.countryCode,
        links: JSON.stringify(p.links),
      },
    });
    for (const field of ['headline', 'summary'] as const) {
      const t = textOf('profile', 'profile', field);
      if (Object.keys(t.text).length) {
        push({ ...base, ref: field, kind: field, text: t.text, staleLocales: t.stale, values: {} });
      }
    }
  }

  for (const e of profile.listExperiences()) {
    const scoped = { ...base, experienceId: e.id };
    push({
      ...scoped,
      ref: `experience:${e.id}`,
      kind: 'experience',
      text: {},
      values: {
        employerName: e.employerName,
        title: e.title,
        employmentType: e.employmentType,
        startDate: e.startDate,
        endDate: e.endDate,
        current: e.current,
        city: e.city,
        countryCode: e.countryCode,
        arrangement: e.arrangement,
      },
    });
    const d = textOf('experience', e.id, 'description');
    if (Object.keys(d.text).length) {
      push({
        ...scoped,
        ref: `experience:${e.id}:description`,
        kind: 'experience_description',
        text: d.text,
        staleLocales: d.stale,
        values: {},
      });
    }
  }

  for (const a of profile.listAchievements()) {
    const t = textOf('achievement', a.id, 'text');
    if (!Object.keys(t.text).length) continue;
    push({
      ...base,
      experienceId: a.experienceId,
      ref: `achievement:${a.id}`,
      kind: 'achievement',
      text: t.text,
      staleLocales: t.stale,
      values: { metricValue: a.metricValue, metricUnit: a.metricUnit, date: a.date },
    });
  }

  for (const ed of profile.listEducation()) {
    push({
      ...base,
      ref: `education:${ed.id}`,
      kind: 'education',
      text: {},
      values: {
        institution: ed.institution,
        degree: ed.degree,
        fieldOfStudy: ed.fieldOfStudy,
        startDate: ed.startDate,
        endDate: ed.endDate,
      },
    });
    const d = textOf('education', ed.id, 'description');
    if (Object.keys(d.text).length) {
      push({
        ...base,
        ref: `education:${ed.id}:description`,
        kind: 'education_description',
        text: d.text,
        staleLocales: d.stale,
        values: {},
      });
    }
  }

  for (const s of profile.listSkills()) {
    push({
      ...base,
      ref: `skill:${s.skillId}`,
      kind: 'skill',
      text: { en: s.nameEn, ...(s.nameFa ? { fa: s.nameFa } : {}) },
      values: { level: s.level, years: s.years },
      extraTechnologies: [s.skillId],
    });
  }

  for (const l of profile.listLanguages()) {
    push({
      ...base,
      ref: `language:${l.languageCode}`,
      kind: 'language',
      text: {},
      values: { languageCode: l.languageCode, proficiency: l.proficiency },
    });
  }

  const projects = new Map(input.projects.map((pr) => [pr.id, pr]));
  const skillRefs = new Set(facts.filter((f) => f.kind === 'skill').map((f) => f.ref));
  for (const item of input.evidence) {
    if (item.status !== 'approved' || item.approvedHash !== item.contentHash) continue;
    if (item.kind === 'profile') continue; // applied to the profile, which is already a fact
    const fromProject = item.source.type === 'project_file' || item.source.type === 'git_metadata';
    const project = item.source.projectId ? projects.get(item.source.projectId) : undefined;
    const locale: Locale = /[؀-ۿ]/.test(item.description) ? 'fa' : 'en';
    push({
      ...base,
      projectId: item.source.projectId,
      hostVisible: !fromProject || (project !== undefined && project.aiSharing !== 'none'),
      ref: `evidence:${item.id}`,
      kind: 'evidence',
      text: { [locale]: item.description },
      values: {
        subject: item.subject,
        evidenceKind: item.kind,
        basis: item.basis,
        confidence: item.confidence,
        skillId: item.skillId,
        project: project?.name ?? null,
        userNote: item.userNote,
      },
      extraTechnologies: item.skillId ? [item.skillId] : [],
    });
    // An approved skill item also makes the skill usable when the profile does not list it.
    if (item.kind === 'skill' && item.skillId && !skillRefs.has(`skill:${item.skillId}`)) {
      skillRefs.add(`skill:${item.skillId}`);
    }
  }

  return {
    facts,
    byRef: new Map(facts.map((f) => [f.ref, f])),
    customSkills,
    excludedDrafts,
  };
}

/** Approved skills: listed in the profile, or backed by approved skill evidence. */
export function usableSkillIds(set: FactSet, hostOnly = false): Set<string> {
  const ids = new Set<string>();
  for (const f of set.facts) {
    if (hostOnly && !f.hostVisible) continue;
    if (f.kind === 'skill') f.technologies.forEach((t) => ids.add(t));
    if (f.kind === 'evidence' && f.values['evidenceKind'] === 'skill') {
      const id = f.values['skillId'];
      if (typeof id === 'string') ids.add(id);
    }
  }
  return ids;
}

/** The facts a version cited, with their hashes at the time (to detect later edits). */
export function factSnapshot(set: FactSet, refs: Iterable<string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const ref of [...new Set(refs)].sort()) {
    const f = set.byRef.get(ref);
    if (f) out[ref] = f.hash;
  }
  return out;
}

/** Refs whose fact was removed or changed since the snapshot was taken. */
export function changedFacts(set: FactSet, snapshot: Record<string, string>): string[] {
  return Object.entries(snapshot)
    .filter(([ref, h]) => set.byRef.get(ref)?.hash !== h)
    .map(([ref]) => ref);
}
