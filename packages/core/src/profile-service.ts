import { comparePartialDates } from './dates.js';
import { CareerPilotError } from './errors.js';
import { directionOf, normalizeText, type Locale, type TextDirection } from './i18n.js';
import { withTranslationStates, type TextWithState } from './localization.js';
import { AI_SHARING_LEVELS, type AiSharingLevel } from './model.js';
import type {
  Achievement,
  Education,
  Experience,
  LanguageSkill,
  LocalizedText,
  Preferences,
  Profile,
  ProjectFolder,
  Skill,
  TextOrigin,
  WorkEligibility,
} from './model.js';
import type { CareerStore, Clock, Hasher, IdGenerator, TextFilter } from './ports.js';
import {
  achievementInputSchema,
  educationInputSchema,
  eligibilityInputSchema,
  experienceInputSchema,
  experiencePatchSchema,
  languageInputSchema,
  localizedTextInputSchema,
  preferencesInputSchema,
  profileInputSchema,
  projectFolderInputSchema,
  skillInputSchema,
  type LocalizedEntityType,
} from './schemas.js';
import { resolveSkill } from './skills.js';
import { validate } from './validate.js';
import { LOCALES } from './i18n.js';

export interface ServiceDeps {
  store: CareerStore;
  clock: Clock;
  ids: IdGenerator;
  hasher: Hasher;
}

export function defaultPreferences(now: string): Preferences {
  return {
    targetRoles: [],
    seniority: [],
    employmentTypes: ['full_time', 'contract'],
    markets: [],
    targetCountries: [],
    workArrangements: [],
    salaryFloor: null,
    timezone: null,
    resumeLocales: ['en'],
    createdAt: now,
    updatedAt: now,
  };
}

export function defaultEligibility(now: string): WorkEligibility {
  return {
    workFromCountry: null,
    rightToWorkCountries: [],
    needsSponsorship: null,
    relocationWilling: null,
    relocationCountries: [],
    createdAt: now,
    updatedAt: now,
  };
}

/** A resolved, display-ready view of the candidate profile in one locale. */
export interface ProfileView {
  locale: Locale;
  direction: TextDirection;
  profile: (Profile & { headline: LocalizedValue; summary: LocalizedValue }) | null;
  experiences: (Experience & { description: LocalizedValue; achievements: AchievementView[] })[];
  education: (Education & { description: LocalizedValue })[];
  languages: LanguageSkill[];
  skills: (Skill & { displayName: string })[];
  otherAchievements: AchievementView[];
  preferences: Preferences;
  staleTranslations: number;
}

export interface AchievementView extends Achievement {
  text: LocalizedValue;
}

export interface LocalizedValue {
  text: string | null;
  /** Locale the text actually came from (may differ when falling back). */
  locale: Locale | null;
  status: LocalizedText['status'] | null;
  stale: boolean;
  /** True when the requested locale had no text and another locale was used. */
  fallback: boolean;
}

const EMPTY_VALUE: LocalizedValue = {
  text: null,
  locale: null,
  status: null,
  stale: false,
  fallback: false,
};

export class ProfileService {
  private readonly store: CareerStore;
  private readonly clock: Clock;
  private readonly ids: IdGenerator;
  private readonly hasher: Hasher;

  constructor(deps: ServiceDeps) {
    this.store = deps.store;
    this.clock = deps.clock;
    this.ids = deps.ids;
    this.hasher = deps.hasher;
  }

  // ---- profile -------------------------------------------------------------------------------

  getProfile(): Profile | undefined {
    return this.store.profile.get();
  }

  updateProfile(input: unknown): Profile {
    const patch = validate(profileInputSchema, input);
    return this.store.transaction(() => {
      const now = this.clock.now();
      const existing = this.store.profile.get();
      if (!existing && !patch.fullName) {
        throw new CareerPilotError('VALIDATION', 'A new profile needs a full name', [
          'fullName: required',
        ]);
      }
      const base: Profile = existing ?? {
        fullName: '',
        email: null,
        phone: null,
        city: null,
        countryCode: null,
        defaultLocale: 'en',
        links: [],
        version: 0,
        createdAt: now,
        updatedAt: now,
      };
      const next: Profile = { ...base };
      if (patch.fullName !== undefined) next.fullName = patch.fullName;
      if (patch.email !== undefined) next.email = patch.email;
      if (patch.phone !== undefined) next.phone = patch.phone;
      if (patch.city !== undefined) next.city = patch.city;
      if (patch.countryCode !== undefined) next.countryCode = patch.countryCode;
      if (patch.defaultLocale !== undefined) next.defaultLocale = patch.defaultLocale;
      if (patch.links !== undefined) next.links = patch.links;
      next.version = base.version + 1;
      next.updatedAt = now;
      this.store.profile.save(next);
      return next;
    });
  }

  /** Bumps the profile version when a related record changes. No-op without a profile. */
  private touchProfile(): void {
    const existing = this.store.profile.get();
    if (!existing) return;
    this.store.profile.save({
      ...existing,
      version: existing.version + 1,
      updatedAt: this.clock.now(),
    });
  }

  private requireProfile(): void {
    if (!this.store.profile.get()) {
      throw new CareerPilotError(
        'INVALID_STATE',
        'Create your profile first (careerpilot profile set --name "Your Name").',
      );
    }
  }

  // ---- experience ----------------------------------------------------------------------------

  listExperiences(): Experience[] {
    return this.store.experiences
      .list()
      .sort(
        (a, b) =>
          Number(b.current) - Number(a.current) ||
          comparePartialDates(b.startDate, a.startDate) ||
          a.sortOrder - b.sortOrder,
      );
  }

  addExperience(input: unknown): Experience {
    const data = validate(experienceInputSchema, input);
    return this.store.transaction(() => {
      this.requireProfile();
      const now = this.clock.now();
      const item: Experience = {
        id: this.ids.newId(),
        ...data,
        sortOrder: this.store.experiences.list().length,
        createdAt: now,
        updatedAt: now,
      };
      this.store.experiences.insert(item);
      this.touchProfile();
      return item;
    });
  }

  updateExperience(id: string, input: unknown): Experience {
    const patch = validate(experiencePatchSchema, input);
    return this.store.transaction(() => {
      const existing = this.mustGet(this.store.experiences.get(id), 'experience', id);
      const merged = { ...existing };
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) (merged as Record<string, unknown>)[key] = value;
      }
      if (patch.current === true && patch.endDate === undefined) merged.endDate = null;
      // Re-validate the merged record so cross-field rules (date order) still hold.
      validate(experienceInputSchema, {
        employerName: merged.employerName,
        title: merged.title,
        employmentType: merged.employmentType,
        startDate: merged.startDate,
        endDate: merged.endDate,
        current: merged.current,
        city: merged.city,
        countryCode: merged.countryCode,
        arrangement: merged.arrangement,
      });
      merged.updatedAt = this.clock.now();
      this.store.experiences.update(merged);
      this.touchProfile();
      return merged;
    });
  }

  removeExperience(id: string): void {
    this.store.transaction(() => {
      this.mustGet(this.store.experiences.get(id), 'experience', id);
      for (const a of this.store.achievements.list().filter((x) => x.experienceId === id)) {
        this.removeAchievementInternal(a.id);
      }
      this.store.texts.removeForEntity('experience', id);
      this.store.experiences.remove(id);
      this.touchProfile();
    });
  }

  // ---- education -----------------------------------------------------------------------------

  listEducation(): Education[] {
    return this.store.education
      .list()
      .sort(
        (a, b) =>
          (b.startDate && a.startDate ? comparePartialDates(b.startDate, a.startDate) : 0) ||
          a.sortOrder - b.sortOrder,
      );
  }

  addEducation(input: unknown): Education {
    const data = validate(educationInputSchema, input);
    return this.store.transaction(() => {
      this.requireProfile();
      const now = this.clock.now();
      const item: Education = {
        id: this.ids.newId(),
        ...data,
        sortOrder: this.store.education.list().length,
        createdAt: now,
        updatedAt: now,
      };
      this.store.education.insert(item);
      this.touchProfile();
      return item;
    });
  }

  removeEducation(id: string): void {
    this.store.transaction(() => {
      this.mustGet(this.store.education.get(id), 'education', id);
      this.store.texts.removeForEntity('education', id);
      this.store.education.remove(id);
      this.touchProfile();
    });
  }

  // ---- languages -----------------------------------------------------------------------------

  listLanguages(): LanguageSkill[] {
    return this.store.languages.list().sort((a, b) => a.languageCode.localeCompare(b.languageCode));
  }

  /** Adds a language, or updates the proficiency when the language is already listed. */
  setLanguage(input: unknown): LanguageSkill {
    const data = validate(languageInputSchema, input);
    return this.store.transaction(() => {
      this.requireProfile();
      const now = this.clock.now();
      const existing = this.store.languages
        .list()
        .find((l) => l.languageCode.toLowerCase() === data.languageCode.toLowerCase());
      if (existing) {
        const updated = { ...existing, proficiency: data.proficiency, updatedAt: now };
        this.store.languages.update(updated);
        this.touchProfile();
        return updated;
      }
      const item: LanguageSkill = { id: this.ids.newId(), ...data, createdAt: now, updatedAt: now };
      this.store.languages.insert(item);
      this.touchProfile();
      return item;
    });
  }

  removeLanguage(idOrCode: string): void {
    this.store.transaction(() => {
      const item =
        this.store.languages.get(idOrCode) ??
        this.store.languages.list().find((l) => l.languageCode === idOrCode);
      const found = this.mustGet(item, 'language', idOrCode);
      this.store.languages.remove(found.id);
      this.touchProfile();
    });
  }

  // ---- skills --------------------------------------------------------------------------------

  listSkills(): Skill[] {
    return this.store.skills.list().sort((a, b) => a.nameEn.localeCompare(b.nameEn));
  }

  /** Adds a skill, or updates level/years when the canonical skill is already listed. */
  setSkill(input: unknown): Skill {
    const data = validate(skillInputSchema, input);
    const resolved = resolveSkill(data.name);
    return this.store.transaction(() => {
      this.requireProfile();
      const now = this.clock.now();
      const existing = this.store.skills.list().find((s) => s.skillId === resolved.skillId);
      if (existing) {
        const updated: Skill = {
          ...existing,
          level: data.level,
          years: data.years,
          updatedAt: now,
        };
        this.store.skills.update(updated);
        this.touchProfile();
        return updated;
      }
      const item: Skill = {
        id: this.ids.newId(),
        skillId: resolved.skillId,
        nameEn: resolved.nameEn,
        nameFa: resolved.nameFa,
        level: data.level,
        years: data.years,
        source: 'user',
        createdAt: now,
        updatedAt: now,
      };
      this.store.skills.insert(item);
      this.touchProfile();
      return item;
    });
  }

  removeSkill(idOrName: string): void {
    this.store.transaction(() => {
      let item = this.store.skills.get(idOrName);
      if (!item) {
        const resolved = resolveSkill(idOrName);
        item = this.store.skills.list().find((s) => s.skillId === resolved.skillId);
      }
      const found = this.mustGet(item, 'skill', idOrName);
      this.store.skills.remove(found.id);
      this.touchProfile();
    });
  }

  // ---- achievements --------------------------------------------------------------------------

  listAchievements(): Achievement[] {
    return this.store.achievements.list();
  }

  /**
   * Adds an achievement. Achievement text is localized, so at least one text is required and
   * is stored in the given locale.
   */
  addAchievement(input: unknown, text: { locale: Locale; text: string }): Achievement {
    const data = validate(achievementInputSchema, input);
    return this.store.transaction(() => {
      this.requireProfile();
      if (data.experienceId)
        this.mustGet(
          this.store.experiences.get(data.experienceId),
          'experience',
          data.experienceId,
        );
      const now = this.clock.now();
      const item: Achievement = { id: this.ids.newId(), ...data, createdAt: now, updatedAt: now };
      this.store.achievements.insert(item);
      this.setText({ entityType: 'achievement', entityId: item.id, field: 'text', ...text });
      this.touchProfile();
      return item;
    });
  }

  removeAchievement(id: string): void {
    this.store.transaction(() => {
      this.removeAchievementInternal(id);
      this.touchProfile();
    });
  }

  private removeAchievementInternal(id: string): void {
    this.mustGet(this.store.achievements.get(id), 'achievement', id);
    this.store.texts.removeForEntity('achievement', id);
    this.store.achievements.remove(id);
  }

  // ---- localized text ------------------------------------------------------------------------

  /**
   * Stores text for one entity field in one locale. Text entered by the user is approved; text
   * proposed by an AI host is stored as a draft and never approved here.
   */
  setText(input: unknown, origin: TextOrigin = 'user'): TextWithState {
    const data = validate(localizedTextInputSchema, input);
    return this.store.transaction(() => {
      this.assertEntityExists(data.entityType, data.entityId);
      const now = this.clock.now();
      const siblings = this.store.texts
        .list({ entityType: data.entityType, entityId: data.entityId })
        .filter((t) => t.field === data.field && t.locale !== data.locale);
      const basisHashes: LocalizedText['basisHashes'] = {};
      for (const locale of data.translationOf ?? []) {
        const source = siblings.find((s) => s.locale === locale);
        if (!source) {
          throw new CareerPilotError('NOT_FOUND', `There is no ${locale} text to translate from`);
        }
        basisHashes[locale] = source.textHash;
      }
      const group = this.store.texts
        .list({ entityType: data.entityType, entityId: data.entityId })
        .filter((t) => t.field === data.field);
      const revision = Math.max(0, ...group.map((t) => t.revision)) + 1;
      const existing = this.store.texts.get(
        data.entityType,
        data.entityId,
        data.field,
        data.locale,
      );
      const text: LocalizedText = {
        id: existing?.id ?? this.ids.newId(),
        entityType: data.entityType,
        entityId: data.entityId,
        field: data.field,
        locale: data.locale,
        text: data.text,
        origin,
        status: origin === 'user' ? 'approved' : 'draft',
        textHash: this.hasher.hash(normalizeText(data.text)),
        basisHashes,
        revision,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      this.store.texts.upsert(text);
      this.touchProfile();
      const state = withTranslationStates([text, ...siblings])[0];
      if (!state) throw new Error('unreachable');
      return state;
    });
  }

  removeText(
    entityType: LocalizedEntityType,
    entityId: string,
    field: string,
    locale: Locale,
  ): void {
    this.store.transaction(() => {
      const existing = this.store.texts.get(entityType, entityId, field, locale);
      const found = this.mustGet(existing, 'text', `${entityType}/${entityId}/${field}/${locale}`);
      this.store.texts.remove(found.id);
      this.touchProfile();
    });
  }

  listTexts(filter: TextFilter = {}): TextWithState[] {
    return withTranslationStates(this.store.texts.list(filter));
  }

  private assertEntityExists(entityType: LocalizedEntityType, entityId: string): void {
    let exists: boolean;
    switch (entityType) {
      case 'profile':
        exists = entityId === 'profile' && this.store.profile.get() !== undefined;
        break;
      case 'experience':
        exists = this.store.experiences.get(entityId) !== undefined;
        break;
      case 'education':
        exists = this.store.education.get(entityId) !== undefined;
        break;
      case 'achievement':
        exists = this.store.achievements.get(entityId) !== undefined;
        break;
      case 'project_folder':
        exists = this.store.projectFolders.get(entityId) !== undefined;
        break;
    }
    if (!exists) {
      throw new CareerPilotError('NOT_FOUND', `No ${entityType} with id "${entityId}"`);
    }
  }

  // ---- preferences and eligibility -----------------------------------------------------------

  getPreferences(): Preferences {
    return this.store.preferences.get() ?? defaultPreferences(this.clock.now());
  }

  updatePreferences(input: unknown): Preferences {
    const patch = validate(preferencesInputSchema, input);
    return this.store.transaction(() => {
      const now = this.clock.now();
      const next: Preferences = { ...this.getPreferences() };
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) (next as unknown as Record<string, unknown>)[key] = value;
      }
      next.updatedAt = now;
      this.store.preferences.save(next);
      return next;
    });
  }

  getEligibility(): WorkEligibility {
    return this.store.eligibility.get() ?? defaultEligibility(this.clock.now());
  }

  updateEligibility(input: unknown): WorkEligibility {
    const patch = validate(eligibilityInputSchema, input);
    return this.store.transaction(() => {
      const now = this.clock.now();
      const next: WorkEligibility = { ...this.getEligibility() };
      for (const [key, value] of Object.entries(patch)) {
        if (value !== undefined) (next as unknown as Record<string, unknown>)[key] = value;
      }
      if (next.relocationWilling === false) next.relocationCountries = [];
      next.updatedAt = now;
      this.store.eligibility.save(next);
      return next;
    });
  }

  // ---- project folders -----------------------------------------------------------------------

  listProjectFolders(): ProjectFolder[] {
    return this.store.projectFolders.list().sort((a, b) => a.name.localeCompare(b.name));
  }

  /**
   * Records a project folder the user has chosen. The caller (infra) must already have checked
   * the path with the project path policy; this only enforces uniqueness. Nothing is scanned.
   */
  registerProjectFolder(
    input: unknown,
    resolved: { path: string; realPath: string },
  ): ProjectFolder {
    const data = validate(projectFolderInputSchema, input);
    return this.store.transaction(() => {
      const all = this.store.projectFolders.list();
      const clash = all.find((p) => p.realPath === resolved.realPath);
      if (clash) {
        throw new CareerPilotError(
          'CONFLICT',
          `This folder is already registered as "${clash.name}"`,
        );
      }
      if (all.some((p) => p.name.toLowerCase() === data.name.toLowerCase())) {
        throw new CareerPilotError(
          'CONFLICT',
          `A project named "${data.name}" is already registered`,
        );
      }
      const now = this.clock.now();
      const item: ProjectFolder = {
        id: this.ids.newId(),
        name: data.name,
        path: resolved.path,
        realPath: resolved.realPath,
        lastScannedAt: null,
        aiSharing: 'none',
        createdAt: now,
        updatedAt: now,
      };
      this.store.projectFolders.insert(item);
      return item;
    });
  }

  /** Finds a registered project by id, unique id prefix (4+ characters) or name. */
  findProjectFolder(idOrName: string): ProjectFolder {
    const all = this.store.projectFolders.list();
    const exact =
      all.find((p) => p.id === idOrName) ??
      all.find((p) => p.name.toLowerCase() === idOrName.toLowerCase());
    if (exact) return exact;
    const prefixed = idOrName.length >= 4 ? all.filter((p) => p.id.startsWith(idOrName)) : [];
    if (prefixed.length === 1 && prefixed[0]) return prefixed[0];
    throw new CareerPilotError('NOT_FOUND', `No registered project "${idOrName}"`);
  }

  /** Sets what AI hosts may read about a project through MCP. Only the CLI calls this. */
  setProjectSharing(idOrName: string, level: AiSharingLevel): ProjectFolder {
    if (!AI_SHARING_LEVELS.includes(level)) {
      throw new CareerPilotError(
        'VALIDATION',
        `Sharing level must be one of ${AI_SHARING_LEVELS.join(', ')}`,
      );
    }
    return this.store.transaction(() => {
      const item = this.findProjectFolder(idOrName);
      const next: ProjectFolder = { ...item, aiSharing: level, updatedAt: this.clock.now() };
      this.store.projectFolders.update(next);
      return next;
    });
  }

  /** Records a completed scan. */
  markProjectScanned(id: string, at: string): ProjectFolder {
    return this.store.transaction(() => {
      const item = this.mustGet(this.store.projectFolders.get(id), 'project folder', id);
      const next: ProjectFolder = { ...item, lastScannedAt: at, updatedAt: this.clock.now() };
      this.store.projectFolders.update(next);
      return next;
    });
  }

  /** Removes a folder from the registry. The folder itself is never touched. */
  unregisterProjectFolder(idOrName: string): ProjectFolder {
    return this.store.transaction(() => {
      const item =
        this.store.projectFolders.get(idOrName) ??
        this.store.projectFolders
          .list()
          .find((p) => p.name.toLowerCase() === idOrName.toLowerCase());
      const found = this.mustGet(item, 'project folder', idOrName);
      this.store.texts.removeForEntity('project_folder', found.id);
      this.store.projectFolders.remove(found.id);
      return found;
    });
  }

  // ---- views ---------------------------------------------------------------------------------

  /** Builds a display-ready profile in one locale, falling back to other locales for text. */
  view(locale?: Locale): ProfileView {
    const profile = this.store.profile.get();
    const effective: Locale = locale ?? profile?.defaultLocale ?? 'en';
    const texts = this.listTexts();
    const pick = (
      entityType: LocalizedEntityType,
      entityId: string,
      field: string,
    ): LocalizedValue => {
      const candidates = texts.filter(
        (t) => t.entityType === entityType && t.entityId === entityId && t.field === field,
      );
      const order = [effective, ...LOCALES.filter((l) => l !== effective)];
      for (const l of order) {
        const t = candidates.find((c) => c.locale === l);
        if (t) {
          return {
            text: t.text,
            locale: t.locale,
            status: t.status,
            stale: t.stale,
            fallback: l !== effective,
          };
        }
      }
      return EMPTY_VALUE;
    };
    const achievements = this.listAchievements().map((a) => ({
      ...a,
      text: pick('achievement', a.id, 'text'),
    }));
    return {
      locale: effective,
      direction: directionOf(effective),
      profile: profile
        ? {
            ...profile,
            headline: pick('profile', 'profile', 'headline'),
            summary: pick('profile', 'profile', 'summary'),
          }
        : null,
      experiences: this.listExperiences().map((e) => ({
        ...e,
        description: pick('experience', e.id, 'description'),
        achievements: achievements.filter((a) => a.experienceId === e.id),
      })),
      education: this.listEducation().map((e) => ({
        ...e,
        description: pick('education', e.id, 'description'),
      })),
      languages: this.listLanguages(),
      skills: this.listSkills().map((s) => ({
        ...s,
        displayName: effective === 'fa' && s.nameFa ? s.nameFa : s.nameEn,
      })),
      otherAchievements: achievements.filter((a) => a.experienceId === null),
      preferences: this.getPreferences(),
      staleTranslations: texts.filter((t) => t.stale).length,
    };
  }

  private mustGet<T>(value: T | undefined, kind: string, id: string): T {
    if (value === undefined) throw new CareerPilotError('NOT_FOUND', `No ${kind} "${id}"`);
    return value;
  }
}
