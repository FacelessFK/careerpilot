-- CareerPilot schema v2: project intelligence, evidence bank and resume import (release v0.2).

-- What an AI host may read about a project through MCP. Scanning consent is separate.
ALTER TABLE project_folders ADD COLUMN ai_sharing TEXT NOT NULL DEFAULT 'none'
  CHECK (ai_sharing IN ('none', 'summary', 'excerpts'));

-- One row per completed or failed scan. File contents are never stored here; only paths,
-- sizes, exclusion reasons and the derived analysis.
CREATE TABLE project_scans (
  id TEXT PRIMARY KEY,
  project_id TEXT NOT NULL REFERENCES project_folders (id) ON DELETE CASCADE,
  status TEXT NOT NULL CHECK (status IN ('completed', 'failed')),
  consent TEXT NOT NULL CHECK (json_valid(consent)),
  limits TEXT NOT NULL CHECK (json_valid(limits)),
  root_real_path TEXT NOT NULL,
  preview_hash TEXT NOT NULL,
  included_count INTEGER NOT NULL CHECK (included_count >= 0),
  excluded_count INTEGER NOT NULL CHECK (excluded_count >= 0),
  bytes_read INTEGER NOT NULL CHECK (bytes_read >= 0),
  report TEXT NOT NULL CHECK (json_valid(report)),
  analysis TEXT CHECK (analysis IS NULL OR json_valid(analysis)),
  error TEXT,
  started_at TEXT NOT NULL,
  finished_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE INDEX project_scans_project ON project_scans (project_id, finished_at);

-- Imported resume files. The extracted text is kept so every proposal can point to a line.
CREATE TABLE resume_imports (
  id TEXT PRIMARY KEY,
  file_name TEXT NOT NULL,
  format TEXT NOT NULL CHECK (format IN ('markdown', 'text', 'docx', 'pdf')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes >= 0),
  sha256 TEXT NOT NULL,
  locale TEXT CHECK (locale IS NULL OR locale IN ('en', 'fa')),
  quality TEXT NOT NULL CHECK (quality IN ('ok', 'partial', 'unreadable')),
  page_count INTEGER,
  extracted_text TEXT NOT NULL,
  warnings TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(warnings)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

CREATE TABLE evidence_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('skill', 'practice', 'architecture', 'functionality', 'profile')),
  skill_id TEXT,
  subject TEXT NOT NULL CHECK (length(subject) BETWEEN 1 AND 120),
  description TEXT NOT NULL CHECK (length(description) BETWEEN 1 AND 1100),
  basis TEXT NOT NULL CHECK (basis IN ('observed', 'inferred', 'unsupported')),
  confidence TEXT NOT NULL CHECK (confidence IN ('high', 'medium', 'low')),
  status TEXT NOT NULL CHECK (status IN ('proposed', 'approved', 'rejected')),
  origin TEXT NOT NULL CHECK (origin IN ('scanner', 'resume_import', 'host', 'user')),
  source_type TEXT NOT NULL
    CHECK (source_type IN ('project_file', 'git_metadata', 'resume', 'host_statement')),
  project_id TEXT REFERENCES project_folders (id) ON DELETE SET NULL,
  scan_id TEXT REFERENCES project_scans (id) ON DELETE SET NULL,
  import_id TEXT REFERENCES resume_imports (id) ON DELETE SET NULL,
  source_path TEXT,
  source_line INTEGER,
  excerpt TEXT CHECK (excerpt IS NULL OR length(excerpt) <= 300),
  reference TEXT,
  profile_update TEXT CHECK (profile_update IS NULL OR json_valid(profile_update)),
  user_note TEXT,
  edited INTEGER NOT NULL CHECK (edited IN (0, 1)),
  dedupe_key TEXT NOT NULL UNIQUE,
  content_hash TEXT NOT NULL,
  approved_hash TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- An approved item always carries the hash it was approved with.
  CHECK ((status = 'approved') = (approved_hash IS NOT NULL))
) STRICT;

CREATE INDEX evidence_items_status ON evidence_items (status, kind);
CREATE INDEX evidence_items_project ON evidence_items (project_id);
CREATE INDEX evidence_items_skill ON evidence_items (skill_id);

-- Append-only audit trail of every proposal, edit and decision.
CREATE TABLE evidence_events (
  id TEXT PRIMARY KEY,
  evidence_id TEXT NOT NULL,
  action TEXT NOT NULL
    CHECK (action IN ('proposed', 'updated', 'edited', 'approved', 'rejected', 'reopened', 'applied')),
  actor TEXT NOT NULL CHECK (actor IN ('scanner', 'resume_import', 'host', 'user_cli')),
  at TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(details)),
  -- Only the interactive CLI can approve, reject, edit, reopen or apply.
  CHECK (action NOT IN ('approved', 'rejected', 'edited', 'reopened', 'applied') OR actor = 'user_cli')
) STRICT;

CREATE INDEX evidence_events_item ON evidence_events (evidence_id, at);

CREATE TRIGGER evidence_events_no_update BEFORE UPDATE ON evidence_events
BEGIN
  SELECT RAISE(ABORT, 'evidence_events is append-only');
END;

CREATE TRIGGER evidence_events_no_delete BEFORE DELETE ON evidence_events
BEGIN
  SELECT RAISE(ABORT, 'evidence_events is append-only');
END;
