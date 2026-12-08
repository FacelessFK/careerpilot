import type {
  ChangeSummary,
  CheckReport,
  DocumentVersion,
  JobAnalysis,
  JobPosting,
  VersionEvent,
  WorkspaceContent,
  WorkspaceDocument,
  WorkspaceStore,
} from '@careerpilot/core';
import type { SqlDriver, SqlRow, SqlValue } from './driver.js';

const str = (v: SqlValue | undefined): string | null =>
  v === null || v === undefined ? null : String(v);

function jobFromRow(r: SqlRow): JobPosting {
  return {
    id: String(r['id']),
    source: String(r['source']) as JobPosting['source'],
    sourceUrl: str(r['source_url']),
    retrievedAt: str(r['retrieved_at']),
    title: str(r['title']),
    company: str(r['company']),
    locale: String(r['locale']) as JobPosting['locale'],
    text: String(r['text']),
    textHash: String(r['text_hash']),
    analysis: JSON.parse(String(r['analysis'])) as JobAnalysis,
    archived: Number(r['archived']) === 1,
    createdAt: String(r['created_at']),
    updatedAt: String(r['updated_at']),
  };
}

function docFromRow(r: SqlRow): WorkspaceDocument {
  return {
    id: String(r['id']),
    kind: String(r['kind']) as WorkspaceDocument['kind'],
    purpose: String(r['purpose']) as WorkspaceDocument['purpose'],
    locale: String(r['locale']) as WorkspaceDocument['locale'],
    jobId: str(r['job_id']),
    createdAt: String(r['created_at']),
    updatedAt: String(r['updated_at']),
  };
}

function versionFromRow(r: SqlRow): DocumentVersion {
  return {
    id: String(r['id']),
    documentId: String(r['document_id']),
    number: Number(r['number']),
    status: String(r['status']) as DocumentVersion['status'],
    origin: String(r['origin']) as DocumentVersion['origin'],
    content: JSON.parse(String(r['content'])) as WorkspaceContent,
    contentHash: String(r['content_hash']),
    factsSnapshot: JSON.parse(String(r['facts_snapshot'])) as Record<string, string>,
    changeSummary: r['change_summary']
      ? (JSON.parse(String(r['change_summary'])) as ChangeSummary)
      : null,
    checks: JSON.parse(String(r['checks'])) as CheckReport,
    approvedHash: str(r['approved_hash']),
    decidedAt: str(r['decided_at']),
    createdAt: String(r['created_at']),
    updatedAt: String(r['updated_at']),
  };
}

/** SQLite implementation of the core's WorkspaceStore. Versions are immutable (trigger). */
export function createWorkspaceStore(db: SqlDriver): WorkspaceStore {
  return {
    transaction: (fn) => db.transaction(fn),
    jobs: {
      list: () => db.all('SELECT * FROM job_postings ORDER BY created_at, rowid').map(jobFromRow),
      get(id) {
        const r = db.get('SELECT * FROM job_postings WHERE id = ?', id);
        return r ? jobFromRow(r) : undefined;
      },
      getByHash(hash) {
        const r = db.get('SELECT * FROM job_postings WHERE text_hash = ?', hash);
        return r ? jobFromRow(r) : undefined;
      },
      insert(j) {
        db.run(
          `INSERT INTO job_postings (id, source, source_url, retrieved_at, title, company, locale, text, text_hash, analysis, archived, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          j.id,
          j.source,
          j.sourceUrl,
          j.retrievedAt,
          j.title,
          j.company,
          j.locale,
          j.text,
          j.textHash,
          JSON.stringify(j.analysis),
          j.archived ? 1 : 0,
          j.createdAt,
          j.updatedAt,
        );
      },
      update(j) {
        const r = db.run(
          'UPDATE job_postings SET title = ?, company = ?, analysis = ?, archived = ?, updated_at = ? WHERE id = ?',
          j.title,
          j.company,
          JSON.stringify(j.analysis),
          j.archived ? 1 : 0,
          j.updatedAt,
          j.id,
        );
        if (r.changes !== 1) throw new Error(`No job ${j.id}`);
      },
    },
    documents: {
      list: () =>
        db.all('SELECT * FROM workspace_documents ORDER BY created_at, rowid').map(docFromRow),
      get(id) {
        const r = db.get('SELECT * FROM workspace_documents WHERE id = ?', id);
        return r ? docFromRow(r) : undefined;
      },
      insert(d) {
        db.run(
          'INSERT INTO workspace_documents (id, kind, purpose, locale, job_id, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
          d.id,
          d.kind,
          d.purpose,
          d.locale,
          d.jobId,
          d.createdAt,
          d.updatedAt,
        );
      },
      touch(id, at) {
        db.run('UPDATE workspace_documents SET updated_at = ? WHERE id = ?', at, id);
      },
    },
    versions: {
      list(documentId) {
        const rows = documentId
          ? db.all(
              'SELECT * FROM document_versions WHERE document_id = ? ORDER BY number',
              documentId,
            )
          : db.all('SELECT * FROM document_versions ORDER BY created_at, rowid');
        return rows.map(versionFromRow);
      },
      get(id) {
        const r = db.get('SELECT * FROM document_versions WHERE id = ?', id);
        return r ? versionFromRow(r) : undefined;
      },
      insert(v) {
        db.run(
          `INSERT INTO document_versions (id, document_id, number, status, origin, content, content_hash, facts_snapshot, change_summary, checks, approved_hash, decided_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          v.id,
          v.documentId,
          v.number,
          v.status,
          v.origin,
          JSON.stringify(v.content),
          v.contentHash,
          JSON.stringify(v.factsSnapshot),
          v.changeSummary ? JSON.stringify(v.changeSummary) : null,
          JSON.stringify(v.checks),
          v.approvedHash,
          v.decidedAt,
          v.createdAt,
          v.updatedAt,
        );
      },
      setStatus(id, status, approvedHash, decidedAt, updatedAt) {
        const r = db.run(
          'UPDATE document_versions SET status = ?, approved_hash = ?, decided_at = ?, updated_at = ? WHERE id = ?',
          status,
          approvedHash,
          decidedAt,
          updatedAt,
          id,
        );
        if (r.changes !== 1) throw new Error(`No version ${id}`);
      },
    },
    events: {
      append(e: VersionEvent) {
        db.run(
          'INSERT INTO document_events (id, version_id, action, actor, at, content_hash, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
          e.id,
          e.versionId,
          e.action,
          e.actor,
          e.at,
          e.contentHash,
          JSON.stringify(e.details),
        );
      },
      list(versionId) {
        const rows = versionId
          ? db.all(
              'SELECT * FROM document_events WHERE version_id = ? ORDER BY at, rowid',
              versionId,
            )
          : db.all('SELECT * FROM document_events ORDER BY at, rowid');
        return rows.map((r) => ({
          id: String(r['id']),
          versionId: String(r['version_id']),
          action: String(r['action']) as VersionEvent['action'],
          actor: String(r['actor']) as VersionEvent['actor'],
          at: String(r['at']),
          contentHash: String(r['content_hash']),
          details: JSON.parse(String(r['details'])) as Record<string, unknown>,
        }));
      },
    },
  };
}
