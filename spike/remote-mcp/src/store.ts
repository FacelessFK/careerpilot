import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { DATA_DIR } from './auth.js';

/** One SQLite file per user. The file name is derived from the authenticated user id only. */
const dir = path.join(DATA_DIR, 'users');
mkdirSync(dir, { recursive: true });

export interface Draft {
  id: string;
  title: string;
  summary: string;
  bullets: string[];
  status: 'proposed' | 'approved';
  proposedBy: string;
  createdAt: string;
  approvedAt: string | null;
  approvedActor: string | null;
}

export function openUserDb(userId: string): DatabaseSync {
  const file = path.join(dir, createHash('sha256').update(userId).digest('hex').slice(0, 32) + '.db');
  const db = new DatabaseSync(file);
  db.exec(`CREATE TABLE IF NOT EXISTS profile (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS drafts (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, summary TEXT NOT NULL, bullets TEXT NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('proposed','approved')),
      proposed_by TEXT NOT NULL, created_at TEXT NOT NULL, approved_at TEXT, approved_actor TEXT,
      CHECK (status <> 'approved' OR approved_actor IN ('user_web_reauth'))
    ) STRICT;`);
  const has = db.prepare('SELECT 1 FROM profile').get();
  if (!has) {
    // Synthetic data only. The marker makes cross-user leaks obvious in tests.
    const profile = {
      name: `Synthetic Person ${userId.slice(0, 6)}`,
      headline: 'Backend developer (synthetic)',
      skills: ['TypeScript', 'Node.js', 'SQLite'],
      marker: `owner:${userId}`,
    };
    db.prepare('INSERT INTO profile (id, json) VALUES (1, ?)').run(JSON.stringify(profile));
  }
  return db;
}

export function getProfile(userId: string): Record<string, unknown> {
  const row = openUserDb(userId).prepare('SELECT json FROM profile WHERE id = 1').get() as { json: string };
  return JSON.parse(row.json);
}

const toDraft = (r: Record<string, unknown>): Draft => ({
  id: String(r.id), title: String(r.title), summary: String(r.summary),
  bullets: JSON.parse(String(r.bullets)), status: r.status as Draft['status'],
  proposedBy: String(r.proposed_by), createdAt: String(r.created_at),
  approvedAt: (r.approved_at as string | null) ?? null, approvedActor: (r.approved_actor as string | null) ?? null,
});

export function listDrafts(userId: string): Draft[] {
  return openUserDb(userId).prepare('SELECT * FROM drafts ORDER BY created_at DESC').all().map(toDraft);
}

export function proposeDraft(userId: string, input: { title: string; summary: string; bullets: string[] }, by: string): Draft {
  const id = randomUUID();
  openUserDb(userId)
    .prepare('INSERT INTO drafts (id,title,summary,bullets,status,proposed_by,created_at) VALUES (?,?,?,?,?,?,?)')
    .run(id, input.title, input.summary, JSON.stringify(input.bullets), 'proposed', by, new Date().toISOString());
  return listDrafts(userId).find((d) => d.id === id)!;
}

export function approveDraft(userId: string, id: string): boolean {
  const r = openUserDb(userId)
    .prepare("UPDATE drafts SET status='approved', approved_at=?, approved_actor='user_web_reauth' WHERE id=? AND status='proposed'")
    .run(new Date().toISOString(), id);
  return Number(r.changes) === 1;
}
