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
  WorkEligibility,
} from './model.js';
import type { LocalizedEntityType } from './schemas.js';

/**
 * Ports implemented by packages/infra. The core never touches a database, filesystem or clock
 * directly, which keeps it testable and independent of the SQLite driver.
 */
export interface Clock {
  /** Current time as an ISO 8601 UTC string. */
  now(): string;
}

export interface IdGenerator {
  newId(): string;
}

export interface Hasher {
  /** Stable hex digest of the given text (SHA-256 in infra). */
  hash(text: string): string;
}

export interface Collection<T extends { id: string }> {
  list(): T[];
  get(id: string): T | undefined;
  insert(item: T): void;
  update(item: T): void;
  remove(id: string): boolean;
}

export interface Singleton<T> {
  get(): T | undefined;
  save(value: T): void;
}

export interface TextFilter {
  entityType?: LocalizedEntityType;
  entityId?: string;
}

export interface TextStore {
  list(filter?: TextFilter): LocalizedText[];
  get(
    entityType: LocalizedEntityType,
    entityId: string,
    field: string,
    locale: string,
  ): LocalizedText | undefined;
  upsert(text: LocalizedText): void;
  remove(id: string): boolean;
  removeForEntity(entityType: LocalizedEntityType, entityId: string): number;
}

export interface CareerStore {
  /** Runs fn atomically. Nested calls join the outer transaction. */
  transaction<T>(fn: () => T): T;
  profile: Singleton<Profile>;
  preferences: Singleton<Preferences>;
  eligibility: Singleton<WorkEligibility>;
  experiences: Collection<Experience>;
  education: Collection<Education>;
  languages: Collection<LanguageSkill>;
  skills: Collection<Skill>;
  achievements: Collection<Achievement>;
  projectFolders: Collection<ProjectFolder>;
  texts: TextStore;
}
