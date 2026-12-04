import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CareerPilotError } from '@careerpilot/core';
import { tempDir, testDrivers } from '../test-support/tmp.js';
import {
  checksumSql,
  loadMigrations,
  migrate,
  migrationStatus,
  schemaVersion,
} from './migrations.js';
import { openDriver } from './open.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

function freshDb(driver = testDrivers()[0] ?? 'node:sqlite') {
  const tmp = tempDir();
  const db = openDriver(driver, join(tmp.dir, 'm.db'));
  cleanups.push(tmp.cleanup, () => db.close());
  return db;
}

function migrationDir(files: Record<string, string>): string {
  const tmp = tempDir();
  cleanups.push(tmp.cleanup);
  const dir = join(tmp.dir, 'migrations');
  mkdirSync(dir);
  for (const [name, sql] of Object.entries(files)) writeFileSync(join(dir, name), sql);
  return dir;
}

describe('migrations', () => {
  it('ships contiguous, loadable migrations', () => {
    const list = loadMigrations();
    expect(list.length).toBeGreaterThanOrEqual(1);
    expect(list.map((m) => m.version)).toEqual(list.map((_, i) => i + 1));
  });

  for (const driver of testDrivers()) {
    it(`builds the full schema from an empty database (${driver})`, () => {
      const db = freshDb(driver);
      expect(migrate(db)).toEqual(loadMigrations().map((m) => m.version));
      const tables = db
        .all("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        .map((r) => r['name']);
      expect(tables).toEqual(
        expect.arrayContaining([
          'profile',
          'work_experience',
          'education',
          'languages',
          'skills',
          'achievements',
          'preferences',
          'work_eligibility',
          'localized_texts',
          'project_folders',
          'schema_migrations',
        ]),
      );
      expect(migrate(db)).toEqual([]);
      expect(schemaVersion(db)).toBe(loadMigrations().length);
    });
  }

  it('has no column that could hold identity or immigration documents', () => {
    const db = freshDb();
    migrate(db);
    const columns = db
      .all(
        "SELECT m.name AS t, p.name AS c FROM sqlite_master m JOIN pragma_table_info(m.name) p WHERE m.type = 'table'",
      )
      .map((r) => String(r['c']));
    for (const c of columns)
      expect(c).not.toMatch(/passport|national|visa|permit|citizen|birth|ssn/i);
  });

  it('upgrades step by step and can stop at a target version', () => {
    const dir = migrationDir({
      '0001_a.sql': 'CREATE TABLE a (id INTEGER PRIMARY KEY) STRICT;',
      '0002_b.sql': 'ALTER TABLE a ADD COLUMN note TEXT;',
      '0003_c.sql': 'CREATE TABLE c (id INTEGER PRIMARY KEY) STRICT;',
    });
    const migrations = loadMigrations(dir);
    const db = freshDb();
    expect(migrate(db, { migrations, targetVersion: 1 })).toEqual([1]);
    db.run('INSERT INTO a (id) VALUES (1)');
    expect(migrationStatus(db, migrations).pending.map((m) => m.version)).toEqual([2, 3]);
    expect(migrate(db, { migrations })).toEqual([2, 3]);
    expect(db.get('SELECT id, note FROM a')).toMatchObject({ id: 1, note: null });
  });

  it('rolls back a failing migration completely', () => {
    const migrations = loadMigrations(
      migrationDir({
        '0001_ok.sql': 'CREATE TABLE ok (id INTEGER) STRICT;',
        '0002_bad.sql': 'CREATE TABLE half (id INTEGER) STRICT; SELECT * FROM nope;',
      }),
    );
    const db = freshDb();
    expect(() => migrate(db, { migrations })).toThrow();
    expect(schemaVersion(db)).toBe(1);
    expect(db.get("SELECT name FROM sqlite_master WHERE name = 'half'")).toBeUndefined();
  });

  it('refuses a database from a newer release', () => {
    const db = freshDb();
    migrate(db);
    db.run(
      "INSERT INTO schema_migrations (version, name, checksum, applied_at) VALUES (999, 'future', 'x', 'now')",
    );
    expect(() => migrate(db)).toThrow(CareerPilotError);
    expect(migrationStatus(db).newerThanApp).toBe(true);
  });

  it('detects edited migration files', () => {
    const db = freshDb();
    migrate(db);
    db.run("UPDATE schema_migrations SET checksum = 'tampered' WHERE version = 1");
    expect(() => migrate(db)).toThrow(/modified/);
  });

  it('computes the same checksum for CRLF and LF files', () => {
    expect(checksumSql('a;\r\nb;\r\n')).toBe(checksumSql('a;\nb;\n'));
  });

  it('rejects gaps in migration numbering', () => {
    const dir = migrationDir({ '0001_a.sql': 'SELECT 1;', '0003_c.sql': 'SELECT 1;' });
    expect(() => loadMigrations(dir)).toThrow(/contiguous/);
  });
});
