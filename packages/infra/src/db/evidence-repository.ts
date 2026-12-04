import type {
  EvidenceEvent,
  EvidenceFilter,
  EvidenceItem,
  EvidenceStore,
  ProfileUpdate,
} from '@careerpilot/core';
import type { SqlDriver, SqlRow, SqlValue } from './driver.js';

const str = (v: SqlValue | undefined): string | null =>
  v === null || v === undefined ? null : String(v);
const num = (v: SqlValue | undefined): number | null =>
  v === null || v === undefined ? null : Number(v);

function itemFromRow(r: SqlRow): EvidenceItem {
  return {
    id: String(r['id']),
    kind: String(r['kind']) as EvidenceItem['kind'],
    skillId: str(r['skill_id']),
    subject: String(r['subject']),
    description: String(r['description']),
    basis: String(r['basis']) as EvidenceItem['basis'],
    confidence: String(r['confidence']) as EvidenceItem['confidence'],
    status: String(r['status']) as EvidenceItem['status'],
    origin: String(r['origin']) as EvidenceItem['origin'],
    source: {
      type: String(r['source_type']) as EvidenceItem['source']['type'],
      projectId: str(r['project_id']),
      scanId: str(r['scan_id']),
      importId: str(r['import_id']),
      path: str(r['source_path']),
      line: num(r['source_line']),
      excerpt: str(r['excerpt']),
      reference: str(r['reference']),
    },
    profileUpdate: r['profile_update']
      ? (JSON.parse(String(r['profile_update'])) as ProfileUpdate)
      : null,
    userNote: str(r['user_note']),
    edited: Number(r['edited']) === 1,
    dedupeKey: String(r['dedupe_key']),
    contentHash: String(r['content_hash']),
    approvedHash: str(r['approved_hash']),
    decidedAt: str(r['decided_at']),
    createdAt: String(r['created_at']),
    updatedAt: String(r['updated_at']),
  };
}

const COLUMNS = [
  'id',
  'kind',
  'skill_id',
  'subject',
  'description',
  'basis',
  'confidence',
  'status',
  'origin',
  'source_type',
  'project_id',
  'scan_id',
  'import_id',
  'source_path',
  'source_line',
  'excerpt',
  'reference',
  'profile_update',
  'user_note',
  'edited',
  'dedupe_key',
  'content_hash',
  'approved_hash',
  'decided_at',
  'created_at',
  'updated_at',
] as const;

function itemValues(i: EvidenceItem): SqlValue[] {
  return [
    i.id,
    i.kind,
    i.skillId,
    i.subject,
    i.description,
    i.basis,
    i.confidence,
    i.status,
    i.origin,
    i.source.type,
    i.source.projectId,
    i.source.scanId,
    i.source.importId,
    i.source.path,
    i.source.line,
    i.source.excerpt,
    i.source.reference,
    i.profileUpdate ? JSON.stringify(i.profileUpdate) : null,
    i.userNote,
    i.edited ? 1 : 0,
    i.dedupeKey,
    i.contentHash,
    i.approvedHash,
    i.decidedAt,
    i.createdAt,
    i.updatedAt,
  ];
}

/** SQLite implementation of the core's EvidenceStore. Events are insert-only (triggers too). */
export function createEvidenceStore(db: SqlDriver): EvidenceStore {
  return {
    transaction: (fn) => db.transaction(fn),
    items: {
      list(filter: EvidenceFilter = {}) {
        const where: string[] = [];
        const params: SqlValue[] = [];
        const add = (col: string, v: string | undefined) => {
          if (v === undefined) return;
          where.push(`${col} = ?`);
          params.push(v);
        };
        add('status', filter.status);
        add('kind', filter.kind);
        add('origin', filter.origin);
        add('project_id', filter.projectId);
        add('import_id', filter.importId);
        add('skill_id', filter.skillId);
        const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
        return db
          .all(`SELECT * FROM evidence_items ${clause} ORDER BY created_at, rowid`, ...params)
          .map(itemFromRow);
      },
      get(id) {
        const r = db.get('SELECT * FROM evidence_items WHERE id = ?', id);
        return r ? itemFromRow(r) : undefined;
      },
      getByDedupeKey(key) {
        const r = db.get('SELECT * FROM evidence_items WHERE dedupe_key = ?', key);
        return r ? itemFromRow(r) : undefined;
      },
      insert(item) {
        db.run(
          `INSERT INTO evidence_items (${COLUMNS.join(', ')}) VALUES (${COLUMNS.map(() => '?').join(', ')})`,
          ...itemValues(item),
        );
      },
      update(item) {
        const r = db.run(
          `UPDATE evidence_items SET ${COLUMNS.slice(1)
            .map((c) => `${c} = ?`)
            .join(', ')} WHERE id = ?`,
          ...itemValues(item).slice(1),
          item.id,
        );
        if (r.changes !== 1) throw new Error(`No evidence item ${item.id}`);
      },
    },
    events: {
      append(e: EvidenceEvent) {
        db.run(
          'INSERT INTO evidence_events (id, evidence_id, action, actor, at, content_hash, details) VALUES (?, ?, ?, ?, ?, ?, ?)',
          e.id,
          e.evidenceId,
          e.action,
          e.actor,
          e.at,
          e.contentHash,
          JSON.stringify(e.details),
        );
      },
      list(evidenceId?: string) {
        const rows = evidenceId
          ? db.all(
              'SELECT * FROM evidence_events WHERE evidence_id = ? ORDER BY at, rowid',
              evidenceId,
            )
          : db.all('SELECT * FROM evidence_events ORDER BY at, rowid');
        return rows.map((r) => ({
          id: String(r['id']),
          evidenceId: String(r['evidence_id']),
          action: String(r['action']) as EvidenceEvent['action'],
          actor: String(r['actor']) as EvidenceEvent['actor'],
          at: String(r['at']),
          contentHash: String(r['content_hash']),
          details: JSON.parse(String(r['details'])) as Record<string, unknown>,
        }));
      },
    },
  };
}
