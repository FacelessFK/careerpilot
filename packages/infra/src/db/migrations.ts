import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { CareerPilotError } from '@careerpilot/core';
import type { SqlDriver } from './driver.js';

export interface Migration {
  version: number;
  name: string;
  sql: string;
  checksum: string;
}

export interface AppliedMigration {
  version: number;
  name: string;
  checksum: string;
  appliedAt: string;
}

/** Directory holding the plain SQL migration files (works from src/ and dist/). */
export const MIGRATIONS_DIR = fileURLToPath(new URL('../../migrations/', import.meta.url));

const FILE_PATTERN = /^(\d{4})_([a-z0-9_]+)\.sql$/;

export function checksumSql(sql: string): string {
  // Normalize line endings so a Windows checkout produces the same checksum.
  return createHash('sha256').update(sql.replace(/\r\n/g, '\n')).digest('hex');
}

export function loadMigrations(dir: string = MIGRATIONS_DIR): Migration[] {
  const migrations = readdirSync(dir)
    .filter((f) => FILE_PATTERN.test(f))
    .sort()
    .map((file) => {
      const match = FILE_PATTERN.exec(file);
      if (!match) throw new Error('unreachable');
      const sql = readFileSync(join(dir, file), 'utf8');
      return { version: Number(match[1]), name: match[2] ?? file, sql, checksum: checksumSql(sql) };
    });
  migrations.forEach((m, i) => {
    if (m.version !== i + 1) {
      throw new Error(
        `Migration versions must be contiguous from 1; found ${m.version} at position ${i + 1}`,
      );
    }
  });
  return migrations;
}

const BOOKKEEPING = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  name TEXT NOT NULL,
  checksum TEXT NOT NULL,
  applied_at TEXT NOT NULL
) STRICT`;

export function appliedMigrations(db: SqlDriver): AppliedMigration[] {
  const exists = db.get(
    "SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = 'schema_migrations'",
  );
  if (!exists) return [];
  return db
    .all('SELECT version, name, checksum, applied_at FROM schema_migrations ORDER BY version')
    .map((r) => ({
      version: Number(r['version']),
      name: String(r['name']),
      checksum: String(r['checksum']),
      appliedAt: String(r['applied_at']),
    }));
}

export function schemaVersion(db: SqlDriver): number {
  const applied = appliedMigrations(db);
  return applied.length === 0 ? 0 : Math.max(...applied.map((m) => m.version));
}

export interface MigrationStatus {
  current: number;
  latest: number;
  pending: Migration[];
  /** Applied migrations whose file changed after they were applied. */
  modified: number[];
  /** True when the database was written by a newer CareerPilot. */
  newerThanApp: boolean;
}

export function migrationStatus(
  db: SqlDriver,
  migrations: Migration[] = loadMigrations(),
): MigrationStatus {
  const applied = appliedMigrations(db);
  const known = new Map(migrations.map((m) => [m.version, m]));
  const current = applied.length === 0 ? 0 : Math.max(...applied.map((m) => m.version));
  const latest = migrations.length === 0 ? 0 : Math.max(...migrations.map((m) => m.version));
  const modified = applied
    .filter((a) => known.has(a.version) && known.get(a.version)?.checksum !== a.checksum)
    .map((a) => a.version);
  const appliedSet = new Set(applied.map((a) => a.version));
  return {
    current,
    latest,
    pending: migrations.filter((m) => !appliedSet.has(m.version)),
    modified,
    newerThanApp: current > latest,
  };
}

export interface MigrateOptions {
  migrations?: Migration[];
  /** Stop after this version (used when restoring an export taken from an older release). */
  targetVersion?: number;
  now?: () => string;
}

/**
 * Applies pending migrations in order, each in its own transaction. Refuses to run when the
 * database is newer than this release or when an applied migration file was modified.
 * Returns the versions that were applied.
 */
export function migrate(db: SqlDriver, options: MigrateOptions = {}): number[] {
  const migrations = options.migrations ?? loadMigrations();
  const now = options.now ?? (() => new Date().toISOString());
  db.exec(BOOKKEEPING);
  const status = migrationStatus(db, migrations);
  if (status.newerThanApp) {
    throw new CareerPilotError(
      'UNSUPPORTED_VERSION',
      `This database uses schema version ${status.current}, but this CareerPilot only knows up to ${status.latest}. Update CareerPilot (git pull, npm install, npm run setup).`,
    );
  }
  if (status.modified.length > 0) {
    throw new CareerPilotError(
      'INVALID_STATE',
      `Applied migration files were modified: ${status.modified.join(', ')}. Restore the original files; never edit an applied migration.`,
    );
  }
  const target = options.targetVersion ?? status.latest;
  const appliedNow: number[] = [];
  for (const migration of status.pending) {
    if (migration.version > target) break;
    db.transaction(() => {
      db.exec(migration.sql);
      db.run(
        'INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (?, ?, ?, ?)',
        migration.version,
        migration.name,
        migration.checksum,
        now(),
      );
    });
    appliedNow.push(migration.version);
  }
  return appliedNow;
}
