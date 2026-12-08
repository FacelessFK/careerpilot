-- CareerPilot schema v3: resume workspace, manual job intake and document versions (release v0.3).

-- Job postings added by the user (pasted text, a file or a URL fetched once on request) or by an
-- AI host (pasted text only). The text is untrusted and stored as given, after cleanup.
CREATE TABLE job_postings (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL CHECK (source IN ('pasted_text', 'file', 'url', 'host')),
  source_url TEXT,
  retrieved_at TEXT,
  title TEXT,
  company TEXT,
  locale TEXT NOT NULL CHECK (locale IN ('en', 'fa')),
  text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 60000),
  text_hash TEXT NOT NULL UNIQUE,
  analysis TEXT NOT NULL CHECK (json_valid(analysis)),
  archived INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

-- One line of work: a resume or cover letter, master or tailored, in one language.
CREATE TABLE workspace_documents (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('resume', 'cover_letter')),
  purpose TEXT NOT NULL CHECK (purpose IN ('master', 'tailored')),
  locale TEXT NOT NULL CHECK (locale IN ('en', 'fa')),
  job_id TEXT REFERENCES job_postings (id) ON DELETE SET NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- A master document never belongs to a job. (A tailored one loses its job if the job is deleted.)
  CHECK (purpose = 'tailored' OR job_id IS NULL)
) STRICT;

CREATE INDEX workspace_documents_job ON workspace_documents (job_id);

-- Immutable versions. Only status, approved_hash, decided_at and updated_at may change.
CREATE TABLE document_versions (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES workspace_documents (id) ON DELETE CASCADE,
  number INTEGER NOT NULL CHECK (number >= 1),
  status TEXT NOT NULL CHECK (status IN ('draft', 'approved', 'rejected')),
  origin TEXT NOT NULL CHECK (origin IN ('user', 'host')),
  content TEXT NOT NULL CHECK (json_valid(content)),
  content_hash TEXT NOT NULL,
  facts_snapshot TEXT NOT NULL CHECK (json_valid(facts_snapshot)),
  change_summary TEXT CHECK (change_summary IS NULL OR json_valid(change_summary)),
  checks TEXT NOT NULL CHECK (json_valid(checks)),
  approved_hash TEXT,
  decided_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (document_id, number),
  -- An approved version always carries the hash it was approved with, and it is its own hash.
  CHECK ((status = 'approved') = (approved_hash IS NOT NULL)),
  CHECK (approved_hash IS NULL OR approved_hash = content_hash)
) STRICT;

CREATE INDEX document_versions_document ON document_versions (document_id, number);

CREATE TRIGGER document_versions_immutable BEFORE UPDATE OF
  id, document_id, number, origin, content, content_hash, facts_snapshot, change_summary, checks, created_at
  ON document_versions
BEGIN
  SELECT RAISE(ABORT, 'document versions are immutable; create a new version');
END;

-- Append-only audit trail of versions: created, approved, rejected, reopened, exported.
CREATE TABLE document_events (
  id TEXT PRIMARY KEY,
  version_id TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('created', 'approved', 'rejected', 'reopened', 'exported')),
  actor TEXT NOT NULL CHECK (actor IN ('user_cli', 'host')),
  at TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  details TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(details)),
  -- Only the interactive CLI can approve, reject, reopen or export.
  CHECK (action = 'created' OR actor = 'user_cli')
) STRICT;

CREATE INDEX document_events_version ON document_events (version_id, at);

CREATE TRIGGER document_events_no_update BEFORE UPDATE ON document_events
BEGIN
  SELECT RAISE(ABORT, 'document_events is append-only');
END;

CREATE TRIGGER document_events_no_delete BEFORE DELETE ON document_events
BEGIN
  SELECT RAISE(ABORT, 'document_events is append-only');
END;
