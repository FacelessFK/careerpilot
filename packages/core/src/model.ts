import type { Locale } from './i18n.js';
import type {
  EMPLOYMENT_TYPES,
  LANGUAGE_PROFICIENCIES,
  LocalizedEntityType,
  MARKETS,
  SENIORITY_LEVELS,
  SKILL_LEVELS,
  TARGET_EMPLOYMENT_TYPES,
  WORK_ARRANGEMENTS,
} from './schemas.js';

/** Stored entities. Timestamps are ISO 8601 UTC strings. */
export interface Timestamps {
  createdAt: string;
  updatedAt: string;
}

export interface ProfileLink {
  label: string;
  url: string;
}

export interface Profile extends Timestamps {
  fullName: string;
  email: string | null;
  phone: string | null;
  city: string | null;
  countryCode: string | null;
  defaultLocale: Locale;
  links: ProfileLink[];
  /** Incremented on every change to the profile or its related records. */
  version: number;
}

export interface Experience extends Timestamps {
  id: string;
  employerName: string;
  title: string;
  employmentType: (typeof EMPLOYMENT_TYPES)[number];
  startDate: string;
  endDate: string | null;
  current: boolean;
  city: string | null;
  countryCode: string | null;
  arrangement: (typeof WORK_ARRANGEMENTS)[number] | null;
  sortOrder: number;
}

export interface Education extends Timestamps {
  id: string;
  institution: string;
  degree: string | null;
  fieldOfStudy: string | null;
  startDate: string | null;
  endDate: string | null;
  sortOrder: number;
}

export interface LanguageSkill extends Timestamps {
  id: string;
  languageCode: string;
  proficiency: (typeof LANGUAGE_PROFICIENCIES)[number];
}

export interface Skill extends Timestamps {
  id: string;
  skillId: string;
  nameEn: string;
  nameFa: string | null;
  level: (typeof SKILL_LEVELS)[number] | null;
  years: number | null;
  /** In v0.1 skills are user-declared. Evidence-backed confidence arrives in v0.2. */
  source: 'user';
}

export interface Achievement extends Timestamps {
  id: string;
  experienceId: string | null;
  metricValue: number | null;
  metricUnit: string | null;
  date: string | null;
}

export interface SalaryFloor {
  amount: number;
  currency: string;
  period: 'year' | 'month' | 'hour';
}

export interface Preferences extends Timestamps {
  targetRoles: string[];
  seniority: (typeof SENIORITY_LEVELS)[number][];
  employmentTypes: (typeof TARGET_EMPLOYMENT_TYPES)[number][];
  markets: (typeof MARKETS)[number][];
  targetCountries: string[];
  workArrangements: (typeof WORK_ARRANGEMENTS)[number][];
  salaryFloor: SalaryFloor | null;
  timezone: string | null;
  resumeLocales: Locale[];
}

export interface WorkEligibility extends Timestamps {
  workFromCountry: string | null;
  rightToWorkCountries: string[];
  /** null means "not answered yet". */
  needsSponsorship: boolean | null;
  relocationWilling: boolean | null;
  relocationCountries: string[];
}

export type TextOrigin = 'user' | 'host';
export type TextStatus = 'draft' | 'approved';

export interface LocalizedText extends Timestamps {
  id: string;
  entityType: LocalizedEntityType;
  entityId: string;
  field: string;
  locale: Locale;
  text: string;
  origin: TextOrigin;
  status: TextStatus;
  /** Hash of the normalized text itself. */
  textHash: string;
  /**
   * Locales this text was declared to match (a translation of), with the hash of their text at
   * that moment. Empty for a plain edit.
   */
  basisHashes: Partial<Record<Locale, string>>;
  /** Write order within one (entity, field) group; higher is newer. */
  revision: number;
}

export interface ProjectFolder extends Timestamps {
  id: string;
  name: string;
  /** Absolute path as given by the user (after resolution). */
  path: string;
  /** Canonical real path at registration time, used to detect moved or replaced folders. */
  realPath: string;
  /** Time of the last completed scan, or null. Each scan needs the user's explicit consent. */
  lastScannedAt: string | null;
  /**
   * What an AI host may read about this project through MCP. Permission to scan locally is not
   * permission to share with an AI provider, so the default is `none`.
   */
  aiSharing: AiSharingLevel;
}

export const AI_SHARING_LEVELS = ['none', 'summary', 'excerpts'] as const;
export type AiSharingLevel = (typeof AI_SHARING_LEVELS)[number];

export const PROFILE_SINGLETON_ID = 'profile';
