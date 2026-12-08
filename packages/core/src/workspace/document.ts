import type { Locale, TextDirection } from '../i18n.js';

/**
 * Renderer-independent resume and cover letter model.
 *
 * Every sentence that says something about the candidate is a Claim with the facts it comes
 * from. Facts that must never be reworded (employer, title, dates, institution, degree, contact
 * details, language levels) are copied from the master profile by CareerPilot; drafts only
 * choose which of them to include and in what order.
 */
export interface Claim {
  id: string;
  text: string;
  /**
   * Fact references ("achievement:<id>", "evidence:<id>", ...). Cover letters may also cite
   * "job:<jobId>" for statements about the job itself.
   */
  sources: string[];
  /**
   * `fact` (default): states something about the candidate and needs sources.
   * `courtesy`: cover-letter greeting-style sentences; no sources, and may not contain numbers
   * or technologies. Shown separately in review so the user can check they claim nothing.
   */
  kind?: 'fact' | 'courtesy';
}

export const RESUME_SECTIONS_ORDER = [
  'summary',
  'experience',
  'projects',
  'skills',
  'education',
  'languages',
  'achievements',
] as const;
export type ResumeSectionName = (typeof RESUME_SECTIONS_ORDER)[number];

export interface ResumeContact {
  fullName: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  countryCode: string | null;
  links: { label: string; url: string }[];
}

export interface ResumeExperienceItem {
  experienceId: string;
  employerName: string;
  title: string;
  employmentType: string;
  startDate: string;
  endDate: string | null;
  current: boolean;
  city: string | null;
  countryCode: string | null;
  arrangement: string | null;
  bullets: Claim[];
}

export interface ResumeEducationItem {
  educationId: string;
  institution: string;
  degree: string | null;
  fieldOfStudy: string | null;
  startDate: string | null;
  endDate: string | null;
  bullets: Claim[];
}

export interface ResumeSkillItem {
  skillId: string;
  name: string;
  /** "skill:<id>" and/or "evidence:<id>". */
  sources: string[];
}

export interface ResumeProjectItem {
  projectId: string;
  name: string;
  bullets: Claim[];
}

export interface ResumeLanguageItem {
  languageCode: string;
  proficiency: string;
}

export interface ResumeDocument {
  kind: 'resume';
  locale: Locale;
  direction: TextDirection;
  contact: ResumeContact;
  headline: Claim | null;
  summary: Claim[];
  experience: ResumeExperienceItem[];
  projects: ResumeProjectItem[];
  skills: ResumeSkillItem[];
  education: ResumeEducationItem[];
  languages: ResumeLanguageItem[];
  /** Achievements not tied to a position. */
  achievements: Claim[];
  sectionOrder: ResumeSectionName[];
}

export interface CoverLetterDocument {
  kind: 'cover_letter';
  locale: Locale;
  direction: TextDirection;
  contact: ResumeContact;
  /** From the job record, which the user entered or confirmed. */
  recipient: { company: string | null; jobTitle: string | null };
  greeting: string;
  paragraphs: Claim[][];
  closing: string;
}

export type WorkspaceContent = ResumeDocument | CoverLetterDocument;

/** Every claim in a document, with a path for messages. */
export function claimsOf(doc: WorkspaceContent): { path: string; claim: Claim }[] {
  const out: { path: string; claim: Claim }[] = [];
  if (doc.kind === 'cover_letter') {
    doc.paragraphs.forEach((p, i) =>
      p.forEach((c, j) => out.push({ path: `paragraphs[${i}][${j}]`, claim: c })),
    );
    return out;
  }
  if (doc.headline) out.push({ path: 'headline', claim: doc.headline });
  doc.summary.forEach((c, i) => out.push({ path: `summary[${i}]`, claim: c }));
  doc.experience.forEach((e, i) =>
    e.bullets.forEach((c, j) => out.push({ path: `experience[${i}].bullets[${j}]`, claim: c })),
  );
  doc.projects.forEach((p, i) =>
    p.bullets.forEach((c, j) => out.push({ path: `projects[${i}].bullets[${j}]`, claim: c })),
  );
  doc.education.forEach((e, i) =>
    e.bullets.forEach((c, j) => out.push({ path: `education[${i}].bullets[${j}]`, claim: c })),
  );
  doc.achievements.forEach((c, i) => out.push({ path: `achievements[${i}]`, claim: c }));
  return out;
}

/** Every fact reference a document depends on, including copied facts. */
export function referencedFacts(doc: WorkspaceContent): string[] {
  const refs = new Set<string>(['contact']);
  for (const { claim } of claimsOf(doc)) claim.sources.forEach((s) => refs.add(s));
  if (doc.kind === 'resume') {
    doc.experience.forEach((e) => refs.add(`experience:${e.experienceId}`));
    doc.education.forEach((e) => refs.add(`education:${e.educationId}`));
    doc.skills.forEach((s) => s.sources.forEach((r) => refs.add(r)));
    doc.languages.forEach((l) => refs.add(`language:${l.languageCode}`));
  }
  return [...refs].filter((r) => !r.startsWith('job:')).sort();
}

/** Labels for rendering. Persian labels follow common Iranian resume conventions. */
export const LABELS: Record<
  Locale,
  Record<
    ResumeSectionName | 'present' | 'draft' | 'coverLetter' | 'remote' | 'hybrid' | 'onsite',
    string
  >
> = {
  en: {
    summary: 'Summary',
    experience: 'Experience',
    projects: 'Projects',
    skills: 'Skills',
    education: 'Education',
    languages: 'Languages',
    achievements: 'Achievements',
    present: 'Present',
    draft: 'DRAFT - not approved',
    coverLetter: 'Cover letter',
    remote: 'Remote',
    hybrid: 'Hybrid',
    onsite: 'On-site',
  },
  fa: {
    summary: 'خلاصه',
    experience: 'سوابق کاری',
    projects: 'پروژه‌ها',
    skills: 'مهارت‌ها',
    education: 'تحصیلات',
    languages: 'زبان‌ها',
    achievements: 'دستاوردها',
    present: 'اکنون',
    draft: 'پیش‌نویس - تأیید نشده',
    coverLetter: 'نامه پوششی',
    remote: 'دورکاری',
    hybrid: 'ترکیبی',
    onsite: 'حضوری',
  },
};

const PROFICIENCY: Record<Locale, Record<string, string>> = {
  en: {
    native: 'Native',
    c2: 'Proficient (C2)',
    c1: 'Advanced (C1)',
    b2: 'Upper intermediate (B2)',
    b1: 'Intermediate (B1)',
    a2: 'Elementary (A2)',
    a1: 'Beginner (A1)',
  },
  fa: {
    native: 'زبان مادری',
    c2: 'مسلط (C2)',
    c1: 'پیشرفته (C1)',
    b2: 'متوسط رو به بالا (B2)',
    b1: 'متوسط (B1)',
    a2: 'مقدماتی (A2)',
    a1: 'مبتدی (A1)',
  },
};

export function proficiencyLabel(level: string, locale: Locale): string {
  return PROFICIENCY[locale][level] ?? level;
}

export function languageName(code: string, locale: Locale): string {
  try {
    return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}
