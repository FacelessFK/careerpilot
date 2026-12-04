import { z } from 'zod';
import { normalizeCountryCode } from './countries.js';
import { isValidTimeZone, partialDateSchema, comparePartialDates } from './dates.js';
import { LOCALES, normalizeDigits } from './i18n.js';
import { looksLikeIdentityDocument } from './sensitive.js';

export const localeSchema = z.enum(LOCALES);

export const countryCodeSchema = z.string().transform((v, ctx) => {
  const code = normalizeCountryCode(v);
  if (!code) {
    ctx.addIssue({ code: 'custom', message: `"${v}" is not an ISO 3166-1 alpha-2 country code` });
    return z.NEVER;
  }
  return code;
});

const countryListSchema = z
  .array(countryCodeSchema)
  .max(250)
  .transform((list) => [...new Set(list)].sort());

/** Free text that is safe to store: trimmed, bounded and free of identity document numbers. */
const safeText = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((v) => !looksLikeIdentityDocument(v), {
      error: 'Text appears to contain an identity or immigration document number',
    });

const httpUrlSchema = z.url({ protocol: /^https?$/ }).max(500);

export const profileLinkSchema = z.strictObject({
  label: safeText(60),
  url: httpUrlSchema,
});

export const phoneSchema = z
  .string()
  .transform((v) => normalizeDigits(v).trim())
  .refine((v) => /^\+?[0-9 ()-]{5,30}$/.test(v), { error: 'Invalid phone number' });

export const profileInputSchema = z.strictObject({
  fullName: safeText(200).optional(),
  email: z.email().max(254).nullable().optional(),
  phone: phoneSchema.nullable().optional(),
  city: safeText(100).nullable().optional(),
  countryCode: countryCodeSchema.nullable().optional(),
  defaultLocale: localeSchema.optional(),
  links: z.array(profileLinkSchema).max(20).optional(),
});
export type ProfileInput = z.input<typeof profileInputSchema>;
export type ProfilePatch = z.output<typeof profileInputSchema>;

export const EMPLOYMENT_TYPES = [
  'full_time',
  'contract',
  'part_time',
  'internship',
  'freelance',
] as const;
export const WORK_ARRANGEMENTS = ['onsite', 'hybrid', 'remote'] as const;

interface DatedValue {
  startDate?: string | null | undefined;
  endDate?: string | null | undefined;
  current?: boolean | undefined;
}

const dateRange = (value: DatedValue, ctx: z.RefinementCtx) => {
  if (value.startDate && value.endDate && comparePartialDates(value.endDate, value.startDate) < 0) {
    ctx.addIssue({ code: 'custom', path: ['endDate'], message: 'End date is before start date' });
  }
  if (value.current && value.endDate) {
    ctx.addIssue({
      code: 'custom',
      path: ['endDate'],
      message: 'A current position has no end date',
    });
  }
};

const experienceFields = {
  employerName: safeText(200),
  title: safeText(200),
  employmentType: z.enum(EMPLOYMENT_TYPES).default('full_time'),
  startDate: partialDateSchema,
  endDate: partialDateSchema.nullable().default(null),
  current: z.boolean().default(false),
  city: safeText(100).nullable().default(null),
  countryCode: countryCodeSchema.nullable().default(null),
  arrangement: z.enum(WORK_ARRANGEMENTS).nullable().default(null),
};

export const experienceInputSchema = z.strictObject(experienceFields).superRefine(dateRange);
export type ExperienceInput = z.input<typeof experienceInputSchema>;
export type ExperienceData = z.output<typeof experienceInputSchema>;

export const experiencePatchSchema = z.strictObject({
  employerName: experienceFields.employerName.optional(),
  title: experienceFields.title.optional(),
  employmentType: z.enum(EMPLOYMENT_TYPES).optional(),
  startDate: partialDateSchema.optional(),
  endDate: partialDateSchema.nullable().optional(),
  current: z.boolean().optional(),
  city: safeText(100).nullable().optional(),
  countryCode: countryCodeSchema.nullable().optional(),
  arrangement: z.enum(WORK_ARRANGEMENTS).nullable().optional(),
});
export type ExperiencePatch = z.output<typeof experiencePatchSchema>;

export const educationInputSchema = z
  .strictObject({
    institution: safeText(200),
    degree: safeText(200).nullable().default(null),
    fieldOfStudy: safeText(200).nullable().default(null),
    startDate: partialDateSchema.nullable().default(null),
    endDate: partialDateSchema.nullable().default(null),
  })
  .superRefine(dateRange);
export type EducationInput = z.input<typeof educationInputSchema>;
export type EducationData = z.output<typeof educationInputSchema>;

export const LANGUAGE_PROFICIENCIES = ['native', 'c2', 'c1', 'b2', 'b1', 'a2', 'a1'] as const;

export const languageInputSchema = z.strictObject({
  languageCode: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z]{2,3}(-[a-z0-9]{2,8})*$/, 'Expected a BCP 47 language tag such as "en" or "fa"'),
  proficiency: z.enum(LANGUAGE_PROFICIENCIES),
});
export type LanguageInput = z.input<typeof languageInputSchema>;
export type LanguageData = z.output<typeof languageInputSchema>;

export const SKILL_LEVELS = ['beginner', 'intermediate', 'advanced', 'expert'] as const;

export const skillInputSchema = z.strictObject({
  name: safeText(80),
  level: z.enum(SKILL_LEVELS).nullable().default(null),
  years: z.number().min(0).max(60).nullable().default(null),
});
export type SkillInput = z.input<typeof skillInputSchema>;

export const achievementInputSchema = z.strictObject({
  experienceId: z.string().min(1).nullable().default(null),
  metricValue: z.number().nullable().default(null),
  metricUnit: safeText(30).nullable().default(null),
  date: partialDateSchema.nullable().default(null),
});
export type AchievementInput = z.input<typeof achievementInputSchema>;
export type AchievementData = z.output<typeof achievementInputSchema>;

export const SENIORITY_LEVELS = [
  'intern',
  'junior',
  'mid',
  'senior',
  'staff',
  'principal',
  'lead',
  'manager',
] as const;
export const TARGET_EMPLOYMENT_TYPES = ['full_time', 'contract'] as const;
export const MARKETS = ['iran', 'international'] as const;

function uniqueEnumList<const V extends string>(values: readonly [V, ...V[]]) {
  return z.array(z.enum(values)).transform((list): V[] => [...new Set(list)]);
}

export const salaryFloorSchema = z.strictObject({
  amount: z.number().positive(),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Expected an ISO 4217 currency code such as USD, EUR or IRR'),
  period: z.enum(['year', 'month', 'hour']),
});

export const preferencesInputSchema = z.strictObject({
  targetRoles: z.array(safeText(100)).max(20).optional(),
  seniority: uniqueEnumList(SENIORITY_LEVELS).optional(),
  employmentTypes: uniqueEnumList(TARGET_EMPLOYMENT_TYPES).optional(),
  markets: uniqueEnumList(MARKETS).optional(),
  targetCountries: countryListSchema.optional(),
  workArrangements: uniqueEnumList(WORK_ARRANGEMENTS).optional(),
  salaryFloor: salaryFloorSchema.nullable().optional(),
  timezone: z
    .string()
    .refine(isValidTimeZone, { error: 'Expected an IANA time zone such as Asia/Tehran' })
    .nullable()
    .optional(),
  resumeLocales: uniqueEnumList(LOCALES)
    .refine((l) => l.length > 0, 'At least one resume language')
    .optional(),
});
export type PreferencesInput = z.input<typeof preferencesInputSchema>;
export type PreferencesPatch = z.output<typeof preferencesInputSchema>;

/**
 * Minimal work eligibility. Deliberately has no citizenship, passport, national ID, visa or
 * permit fields. Unknown keys are rejected.
 */
export const eligibilityInputSchema = z.strictObject({
  workFromCountry: countryCodeSchema.nullable().optional(),
  rightToWorkCountries: countryListSchema.optional(),
  needsSponsorship: z.boolean().nullable().optional(),
  relocationWilling: z.boolean().nullable().optional(),
  relocationCountries: countryListSchema.optional(),
});
export type EligibilityInput = z.input<typeof eligibilityInputSchema>;
export type EligibilityPatch = z.output<typeof eligibilityInputSchema>;

/** Which entities have which per-locale text fields. */
export const LOCALIZED_FIELDS = {
  profile: ['headline', 'summary'],
  experience: ['description'],
  education: ['description'],
  achievement: ['text'],
  project_folder: ['description'],
} as const;
export type LocalizedEntityType = keyof typeof LOCALIZED_FIELDS;
export const LOCALIZED_ENTITY_TYPES = Object.keys(LOCALIZED_FIELDS) as LocalizedEntityType[];

export const localizedTextInputSchema = z
  .strictObject({
    entityType: z.enum(LOCALIZED_ENTITY_TYPES as [LocalizedEntityType, ...LocalizedEntityType[]]),
    entityId: z.string().min(1),
    field: z.string().min(1),
    locale: localeSchema,
    text: safeText(5000),
    /** Declares this text a translation of the current text in these locales. */
    translationOf: z.array(localeSchema).max(LOCALES.length).optional(),
  })
  .superRefine((v, ctx) => {
    if (v.translationOf?.includes(v.locale)) {
      ctx.addIssue({
        code: 'custom',
        path: ['translationOf'],
        message: 'A text cannot be a translation of itself',
      });
    }
    const fields = LOCALIZED_FIELDS[v.entityType] as readonly string[];
    if (!fields.includes(v.field)) {
      ctx.addIssue({
        code: 'custom',
        path: ['field'],
        message: `"${v.entityType}" has no text field "${v.field}". Fields: ${fields.join(', ')}`,
      });
    }
  });
export type LocalizedTextInput = z.input<typeof localizedTextInputSchema>;

export const projectFolderInputSchema = z.strictObject({
  name: safeText(100),
  path: z.string().min(1).max(4096),
});
export type ProjectFolderInput = z.input<typeof projectFolderInputSchema>;
