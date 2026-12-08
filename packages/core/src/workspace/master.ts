import { directionOf, type Locale } from '../i18n.js';
import { resolveSkill } from '../skills.js';
import {
  RESUME_SECTIONS_ORDER,
  type Claim,
  type ResumeContact,
  type ResumeDocument,
  type ResumeEducationItem,
  type ResumeExperienceItem,
  type ResumeSkillItem,
  type WorkspaceContent,
} from './document.js';
import type { FactSet, ResumeFact } from './facts.js';

/** Text of a fact in the wanted language, falling back to the other language. */
export function factText(fact: ResumeFact, locale: Locale): string | null {
  return fact.text[locale] ?? fact.text[locale === 'fa' ? 'en' : 'fa'] ?? null;
}

export function contactFrom(set: FactSet): ResumeContact | null {
  const c = set.byRef.get('contact');
  if (!c) return null;
  const v = c.values;
  const str = (x: unknown) => (typeof x === 'string' ? x : null);
  return {
    fullName: String(v['fullName']),
    email: str(v['email']),
    phone: str(v['phone']),
    city: str(v['city']),
    countryCode: str(v['countryCode']),
    links: JSON.parse(String(v['links'] ?? '[]')) as ResumeContact['links'],
  };
}

export function experienceItem(fact: ResumeFact, bullets: Claim[]): ResumeExperienceItem {
  const v = fact.values;
  const str = (x: unknown) => (typeof x === 'string' ? x : null);
  return {
    experienceId: fact.ref.slice('experience:'.length),
    employerName: String(v['employerName']),
    title: String(v['title']),
    employmentType: String(v['employmentType']),
    startDate: String(v['startDate']),
    endDate: str(v['endDate']),
    current: v['current'] === true,
    city: str(v['city']),
    countryCode: str(v['countryCode']),
    arrangement: str(v['arrangement']),
    bullets,
  };
}

export function educationItem(fact: ResumeFact, bullets: Claim[]): ResumeEducationItem {
  const v = fact.values;
  const str = (x: unknown) => (typeof x === 'string' ? x : null);
  return {
    educationId: fact.ref.slice('education:'.length),
    institution: String(v['institution']),
    degree: str(v['degree']),
    fieldOfStudy: str(v['fieldOfStudy']),
    startDate: str(v['startDate']),
    endDate: str(v['endDate']),
    bullets,
  };
}

/** A claim that states a fact's own text, verbatim. */
export function verbatimClaim(fact: ResumeFact, locale: Locale): Claim | null {
  const text = factText(fact, locale);
  return text ? { id: '', text, sources: [fact.ref] } : null;
}

/** Skills usable on a resume: profile skills plus skills with approved evidence. */
export function skillItems(set: FactSet, locale: Locale, hostOnly = false): ResumeSkillItem[] {
  const items = new Map<string, ResumeSkillItem>();
  for (const f of set.facts) {
    if (f.kind !== 'skill') continue;
    const skillId = f.ref.slice('skill:'.length);
    items.set(skillId, {
      skillId,
      name: (locale === 'fa' ? f.text.fa : undefined) ?? f.text.en ?? skillId,
      sources: [f.ref],
    });
  }
  for (const f of set.facts) {
    if (f.kind !== 'evidence' || f.values['evidenceKind'] !== 'skill') continue;
    if (hostOnly && !f.hostVisible) continue;
    const skillId = f.values['skillId'];
    if (typeof skillId !== 'string') continue;
    const existing = items.get(skillId);
    if (existing) {
      existing.sources.push(f.ref);
      continue;
    }
    const known = resolveSkill(
      skillId.startsWith('custom:') ? String(f.values['subject']) : skillId,
    );
    const name =
      known.inCatalog || !skillId.startsWith('custom:')
        ? ((locale === 'fa' ? known.nameFa : null) ?? known.nameEn)
        : String(f.values['subject']);
    items.set(skillId, { skillId, name, sources: [f.ref] });
  }
  return [...items.values()];
}

/** Gives claims stable ids in document order (c1, c2, ...). */
export function numberClaims<T extends WorkspaceContent>(doc: T): T {
  let n = 0;
  const fix = (c: Claim) => {
    c.id = `c${++n}`;
  };
  if (doc.kind === 'cover_letter') {
    doc.paragraphs.forEach((p) => p.forEach(fix));
    return doc;
  }
  if (doc.headline) fix(doc.headline);
  doc.summary.forEach(fix);
  doc.experience.forEach((e) => e.bullets.forEach(fix));
  doc.projects.forEach((p) => p.bullets.forEach(fix));
  doc.education.forEach((e) => e.bullets.forEach(fix));
  doc.achievements.forEach(fix);
  return doc;
}

/**
 * The master resume in one language: everything in the profile, verbatim, in profile order.
 * English and Persian masters come from the same facts; only descriptive text differs.
 */
export function buildMasterResume(set: FactSet, locale: Locale): ResumeDocument | null {
  const contact = contactFrom(set);
  if (!contact) return null;
  const get = (ref: string) => set.byRef.get(ref);
  const headline = get('headline');
  const summary = get('summary');
  const experience: ResumeExperienceItem[] = [];
  for (const f of set.facts) {
    if (f.kind !== 'experience') continue;
    const id = f.ref.slice('experience:'.length);
    const bullets: Claim[] = [];
    const desc = get(`experience:${id}:description`);
    const d = desc ? verbatimClaim(desc, locale) : null;
    if (d) bullets.push(d);
    for (const a of set.facts) {
      if (a.kind === 'achievement' && a.experienceId === id) {
        const c = verbatimClaim(a, locale);
        if (c) bullets.push(c);
      }
    }
    experience.push(experienceItem(f, bullets));
  }
  const education: ResumeEducationItem[] = [];
  for (const f of set.facts) {
    if (f.kind !== 'education') continue;
    const desc = get(`${f.ref}:description`);
    const d = desc ? verbatimClaim(desc, locale) : null;
    education.push(educationItem(f, d ? [d] : []));
  }
  const achievements = set.facts
    .filter((f) => f.kind === 'achievement' && f.experienceId === null)
    .map((f) => verbatimClaim(f, locale))
    .filter((c): c is Claim => c !== null);
  const doc: ResumeDocument = {
    kind: 'resume',
    locale,
    direction: directionOf(locale),
    contact,
    headline: headline ? verbatimClaim(headline, locale) : null,
    summary: summary ? [verbatimClaim(summary, locale)].filter((c): c is Claim => c !== null) : [],
    experience,
    projects: [],
    skills: skillItems(set, locale),
    education,
    languages: set.facts
      .filter((f) => f.kind === 'language')
      .map((f) => ({
        languageCode: String(f.values['languageCode']),
        proficiency: String(f.values['proficiency']),
      })),
    achievements,
    sectionOrder: [...RESUME_SECTIONS_ORDER],
  };
  return numberClaims(doc);
}
