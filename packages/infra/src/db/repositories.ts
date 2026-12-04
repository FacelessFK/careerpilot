import type {
  Achievement,
  CareerStore,
  Collection,
  Education,
  Experience,
  LanguageSkill,
  LocalizedEntityType,
  LocalizedText,
  Preferences,
  Profile,
  ProjectFolder,
  Singleton,
  Skill,
  TextFilter,
  TextStore,
  WorkEligibility,
} from '@careerpilot/core';
import type { SqlDriver, SqlRow, SqlValue } from './driver.js';

type Conv = 'text' | 'num' | 'bool' | 'json';
type ColumnSpec<T> = { [K in keyof T]-?: readonly [column: string, conv: Conv] };

function toSql(value: unknown, conv: Conv): SqlValue {
  if (value === null || value === undefined) return null;
  switch (conv) {
    case 'bool':
      return value ? 1 : 0;
    case 'json':
      return JSON.stringify(value);
    case 'num':
      return Number(value);
    case 'text':
      return typeof value === 'string' ? value : JSON.stringify(value);
  }
}

function fromSql(value: SqlValue | undefined, conv: Conv): unknown {
  if (value === null || value === undefined) return null;
  switch (conv) {
    case 'bool':
      return Number(value) === 1;
    case 'json':
      return JSON.parse(String(value)) as unknown;
    case 'num':
      return Number(value);
    case 'text':
      return String(value);
  }
}

class Mapper<T extends object> {
  readonly keys: (keyof T & string)[];
  constructor(
    readonly table: string,
    readonly spec: ColumnSpec<T>,
  ) {
    this.keys = Object.keys(spec) as (keyof T & string)[];
  }

  columns(): string[] {
    return this.keys.map((k) => this.spec[k][0]);
  }

  values(item: T): SqlValue[] {
    return this.keys.map((k) => toSql(item[k], this.spec[k][1]));
  }

  fromRow(row: SqlRow): T {
    const out: Record<string, unknown> = {};
    for (const k of this.keys) {
      const [column, conv] = this.spec[k];
      out[k] = fromSql(row[column], conv);
    }
    return out as T;
  }
}

class SqlCollection<T extends { id: string }> implements Collection<T> {
  constructor(
    private readonly db: SqlDriver,
    private readonly mapper: Mapper<T>,
  ) {}

  list(): T[] {
    return this.db
      .all(`SELECT * FROM ${this.mapper.table} ORDER BY created_at, rowid`)
      .map((r) => this.mapper.fromRow(r));
  }

  get(id: string): T | undefined {
    const row = this.db.get(`SELECT * FROM ${this.mapper.table} WHERE id = ?`, id);
    return row ? this.mapper.fromRow(row) : undefined;
  }

  insert(item: T): void {
    const cols = this.mapper.columns();
    this.db.run(
      `INSERT INTO ${this.mapper.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`,
      ...this.mapper.values(item),
    );
  }

  update(item: T): void {
    const cols = this.mapper.columns();
    const result = this.db.run(
      `UPDATE ${this.mapper.table} SET ${cols.map((c) => `${c} = ?`).join(', ')} WHERE id = ?`,
      ...this.mapper.values(item),
      item.id,
    );
    if (result.changes !== 1) throw new Error(`No row ${item.id} in ${this.mapper.table}`);
  }

  remove(id: string): boolean {
    return this.db.run(`DELETE FROM ${this.mapper.table} WHERE id = ?`, id).changes > 0;
  }
}

class SqlSingleton<T extends object> implements Singleton<T> {
  constructor(
    private readonly db: SqlDriver,
    private readonly mapper: Mapper<T>,
    private readonly id: string,
  ) {}

  get(): T | undefined {
    const row = this.db.get(`SELECT * FROM ${this.mapper.table} WHERE id = ?`, this.id);
    return row ? this.mapper.fromRow(row) : undefined;
  }

  save(value: T): void {
    const cols = this.mapper.columns();
    this.db.run(
      `INSERT INTO ${this.mapper.table} (id, ${cols.join(', ')}) VALUES (?, ${cols.map(() => '?').join(', ')})
       ON CONFLICT (id) DO UPDATE SET ${cols.map((c) => `${c} = excluded.${c}`).join(', ')}`,
      this.id,
      ...this.mapper.values(value),
    );
  }
}

const ts = { createdAt: ['created_at', 'text'], updatedAt: ['updated_at', 'text'] } as const;

export const profileMapper = new Mapper<Profile>('profile', {
  fullName: ['full_name', 'text'],
  email: ['email', 'text'],
  phone: ['phone', 'text'],
  city: ['city', 'text'],
  countryCode: ['country_code', 'text'],
  defaultLocale: ['default_locale', 'text'],
  links: ['links', 'json'],
  version: ['version', 'num'],
  ...ts,
});

export const experienceMapper = new Mapper<Experience>('work_experience', {
  id: ['id', 'text'],
  employerName: ['employer_name', 'text'],
  title: ['title', 'text'],
  employmentType: ['employment_type', 'text'],
  startDate: ['start_date', 'text'],
  endDate: ['end_date', 'text'],
  current: ['is_current', 'bool'],
  city: ['city', 'text'],
  countryCode: ['country_code', 'text'],
  arrangement: ['arrangement', 'text'],
  sortOrder: ['sort_order', 'num'],
  ...ts,
});

export const educationMapper = new Mapper<Education>('education', {
  id: ['id', 'text'],
  institution: ['institution', 'text'],
  degree: ['degree', 'text'],
  fieldOfStudy: ['field_of_study', 'text'],
  startDate: ['start_date', 'text'],
  endDate: ['end_date', 'text'],
  sortOrder: ['sort_order', 'num'],
  ...ts,
});

export const languageMapper = new Mapper<LanguageSkill>('languages', {
  id: ['id', 'text'],
  languageCode: ['language_code', 'text'],
  proficiency: ['proficiency', 'text'],
  ...ts,
});

export const skillMapper = new Mapper<Skill>('skills', {
  id: ['id', 'text'],
  skillId: ['skill_id', 'text'],
  nameEn: ['name_en', 'text'],
  nameFa: ['name_fa', 'text'],
  level: ['level', 'text'],
  years: ['years', 'num'],
  source: ['source', 'text'],
  ...ts,
});

export const achievementMapper = new Mapper<Achievement>('achievements', {
  id: ['id', 'text'],
  experienceId: ['experience_id', 'text'],
  metricValue: ['metric_value', 'num'],
  metricUnit: ['metric_unit', 'text'],
  date: ['achieved_on', 'text'],
  ...ts,
});

export const preferencesMapper = new Mapper<Preferences>('preferences', {
  targetRoles: ['target_roles', 'json'],
  seniority: ['seniority', 'json'],
  employmentTypes: ['employment_types', 'json'],
  markets: ['markets', 'json'],
  targetCountries: ['target_countries', 'json'],
  workArrangements: ['work_arrangements', 'json'],
  salaryFloor: ['salary_floor', 'json'],
  timezone: ['timezone', 'text'],
  resumeLocales: ['resume_locales', 'json'],
  ...ts,
});

export const eligibilityMapper = new Mapper<WorkEligibility>('work_eligibility', {
  workFromCountry: ['work_from_country', 'text'],
  rightToWorkCountries: ['right_to_work_countries', 'json'],
  needsSponsorship: ['needs_sponsorship', 'bool'],
  relocationWilling: ['relocation_willing', 'bool'],
  relocationCountries: ['relocation_countries', 'json'],
  ...ts,
});

export const textMapper = new Mapper<LocalizedText>('localized_texts', {
  id: ['id', 'text'],
  entityType: ['entity_type', 'text'],
  entityId: ['entity_id', 'text'],
  field: ['field', 'text'],
  locale: ['locale', 'text'],
  text: ['text', 'text'],
  origin: ['origin', 'text'],
  status: ['status', 'text'],
  textHash: ['text_hash', 'text'],
  basisHashes: ['basis_hashes', 'json'],
  revision: ['revision', 'num'],
  ...ts,
});

export const projectFolderMapper = new Mapper<ProjectFolder>('project_folders', {
  id: ['id', 'text'],
  name: ['name', 'text'],
  path: ['path', 'text'],
  realPath: ['real_path', 'text'],
  lastScannedAt: ['last_scanned_at', 'text'],
  aiSharing: ['ai_sharing', 'text'],
  ...ts,
});

class SqlTextStore implements TextStore {
  private readonly collection: SqlCollection<LocalizedText>;

  constructor(private readonly db: SqlDriver) {
    this.collection = new SqlCollection(db, textMapper);
  }

  list(filter: TextFilter = {}): LocalizedText[] {
    const where: string[] = [];
    const params: SqlValue[] = [];
    if (filter.entityType) {
      where.push('entity_type = ?');
      params.push(filter.entityType);
    }
    if (filter.entityId) {
      where.push('entity_id = ?');
      params.push(filter.entityId);
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
    return this.db
      .all(
        `SELECT * FROM localized_texts ${clause} ORDER BY entity_type, entity_id, field, locale`,
        ...params,
      )
      .map((r) => textMapper.fromRow(r));
  }

  get(
    entityType: LocalizedEntityType,
    entityId: string,
    field: string,
    locale: string,
  ): LocalizedText | undefined {
    const row = this.db.get(
      'SELECT * FROM localized_texts WHERE entity_type = ? AND entity_id = ? AND field = ? AND locale = ?',
      entityType,
      entityId,
      field,
      locale,
    );
    return row ? textMapper.fromRow(row) : undefined;
  }

  upsert(text: LocalizedText): void {
    if (this.collection.get(text.id)) this.collection.update(text);
    else this.collection.insert(text);
  }

  remove(id: string): boolean {
    return this.collection.remove(id);
  }

  removeForEntity(entityType: LocalizedEntityType, entityId: string): number {
    return this.db.run(
      'DELETE FROM localized_texts WHERE entity_type = ? AND entity_id = ?',
      entityType,
      entityId,
    ).changes;
  }
}

/** SQLite implementation of the core's CareerStore port. */
export function createSqlStore(db: SqlDriver): CareerStore {
  return {
    transaction: (fn) => db.transaction(fn),
    profile: new SqlSingleton(db, profileMapper, 'profile'),
    preferences: new SqlSingleton(db, preferencesMapper, 'preferences'),
    eligibility: new SqlSingleton(db, eligibilityMapper, 'work_eligibility'),
    experiences: new SqlCollection(db, experienceMapper),
    education: new SqlCollection(db, educationMapper),
    languages: new SqlCollection(db, languageMapper),
    skills: new SqlCollection(db, skillMapper),
    achievements: new SqlCollection(db, achievementMapper),
    projectFolders: new SqlCollection(db, projectFolderMapper),
    texts: new SqlTextStore(db),
  };
}
