-- CareerPilot schema v1: local foundation and candidate profile (release v0.1).
-- Every table has created_at and updated_at as ISO 8601 UTC text.
-- Language-neutral facts are stored once; descriptive text lives in localized_texts.

CREATE TABLE app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
) STRICT;

CREATE TABLE profile (
  id TEXT PRIMARY KEY CHECK (id = 'profile'),
  full_name TEXT NOT NULL CHECK (length(full_name) BETWEEN 1 AND 200),
  email TEXT,
  phone TEXT,
  city TEXT,
  country_code TEXT CHECK (country_code IS NULL OR length(country_code) = 2),
  default_locale TEXT NOT NULL CHECK (default_locale IN ('en', 'fa')),
  links TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(links)),
  version INTEGER NOT NULL CHECK (version >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE work_experience (
  id TEXT PRIMARY KEY,
  employer_name TEXT NOT NULL,
  title TEXT NOT NULL,
  employment_type TEXT NOT NULL
    CHECK (employment_type IN ('full_time', 'contract', 'part_time', 'internship', 'freelance')),
  start_date TEXT NOT NULL,
  end_date TEXT,
  is_current INTEGER NOT NULL CHECK (is_current IN (0, 1)),
  city TEXT,
  country_code TEXT CHECK (country_code IS NULL OR length(country_code) = 2),
  arrangement TEXT CHECK (arrangement IS NULL OR arrangement IN ('onsite', 'hybrid', 'remote')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (NOT (is_current = 1 AND end_date IS NOT NULL))
) STRICT;

CREATE TABLE education (
  id TEXT PRIMARY KEY,
  institution TEXT NOT NULL,
  degree TEXT,
  field_of_study TEXT,
  start_date TEXT,
  end_date TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE languages (
  id TEXT PRIMARY KEY,
  language_code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  proficiency TEXT NOT NULL CHECK (proficiency IN ('native', 'c2', 'c1', 'b2', 'b1', 'a2', 'a1')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE skills (
  id TEXT PRIMARY KEY,
  skill_id TEXT NOT NULL UNIQUE,
  name_en TEXT NOT NULL,
  name_fa TEXT,
  level TEXT CHECK (level IS NULL OR level IN ('beginner', 'intermediate', 'advanced', 'expert')),
  years REAL CHECK (years IS NULL OR (years >= 0 AND years <= 60)),
  source TEXT NOT NULL CHECK (source IN ('user')),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE achievements (
  id TEXT PRIMARY KEY,
  experience_id TEXT REFERENCES work_experience (id) ON DELETE CASCADE,
  metric_value REAL,
  metric_unit TEXT,
  achieved_on TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX achievements_experience ON achievements (experience_id);

CREATE TABLE preferences (
  id TEXT PRIMARY KEY CHECK (id = 'preferences'),
  target_roles TEXT NOT NULL CHECK (json_valid(target_roles)),
  seniority TEXT NOT NULL CHECK (json_valid(seniority)),
  employment_types TEXT NOT NULL CHECK (json_valid(employment_types)),
  markets TEXT NOT NULL CHECK (json_valid(markets)),
  target_countries TEXT NOT NULL CHECK (json_valid(target_countries)),
  work_arrangements TEXT NOT NULL CHECK (json_valid(work_arrangements)),
  salary_floor TEXT CHECK (salary_floor IS NULL OR json_valid(salary_floor)),
  timezone TEXT,
  resume_locales TEXT NOT NULL CHECK (json_valid(resume_locales)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

-- Minimal work eligibility. By design there are no citizenship, passport, national ID,
-- visa or permit columns.
CREATE TABLE work_eligibility (
  id TEXT PRIMARY KEY CHECK (id = 'work_eligibility'),
  work_from_country TEXT CHECK (work_from_country IS NULL OR length(work_from_country) = 2),
  right_to_work_countries TEXT NOT NULL CHECK (json_valid(right_to_work_countries)),
  needs_sponsorship INTEGER CHECK (needs_sponsorship IS NULL OR needs_sponsorship IN (0, 1)),
  relocation_willing INTEGER CHECK (relocation_willing IS NULL OR relocation_willing IN (0, 1)),
  relocation_countries TEXT NOT NULL CHECK (json_valid(relocation_countries)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE localized_texts (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL
    CHECK (entity_type IN ('profile', 'experience', 'education', 'achievement', 'project_folder')),
  entity_id TEXT NOT NULL,
  field TEXT NOT NULL,
  locale TEXT NOT NULL CHECK (locale IN ('en', 'fa')),
  text TEXT NOT NULL,
  origin TEXT NOT NULL CHECK (origin IN ('user', 'host')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'approved')),
  text_hash TEXT NOT NULL,
  basis_hashes TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(basis_hashes)),
  revision INTEGER NOT NULL CHECK (revision >= 1),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (entity_type, entity_id, field, locale)
) STRICT;

CREATE TABLE project_folders (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  path TEXT NOT NULL,
  real_path TEXT NOT NULL UNIQUE,
  last_scanned_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;
