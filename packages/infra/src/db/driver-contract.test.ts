import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { tempDir, testDrivers } from '../test-support/tmp.js';
import type { SqlDriver } from './driver.js';
import { openDriver } from './open.js';

/** Every SqlDriver implementation must pass this suite unchanged. */
for (const name of testDrivers()) {
  describe(`SqlDriver contract: ${name}`, () => {
    const cleanups: (() => void)[] = [];
    afterEach(() => {
      while (cleanups.length) cleanups.pop()?.();
    });
    const open = (file = 'test.db', readOnly = false): SqlDriver => {
      const tmp = tempDir();
      const db = openDriver(name, join(tmp.dir, file), { readOnly });
      cleanups.push(tmp.cleanup, () => db.close());
      return db;
    };
    const setup = (db: SqlDriver) =>
      db.exec(`CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT, score REAL, data BLOB) STRICT;
               CREATE TABLE parent (id TEXT PRIMARY KEY) STRICT;
               CREATE TABLE child (id TEXT PRIMARY KEY, parent_id TEXT REFERENCES parent(id)) STRICT;`);

    it('reports its name and open state', () => {
      const db = open();
      expect(db.name).toBe(name);
      expect(db.isOpen).toBe(true);
      db.close();
      expect(db.isOpen).toBe(false);
    });

    it('round-trips text, numbers, null, unicode and blobs with positional parameters', () => {
      const db = open();
      setup(db);
      db.run(
        'INSERT INTO t (name, score, data) VALUES (?, ?, ?)',
        'سارا',
        1.5,
        new Uint8Array([1, 2, 3]),
      );
      db.run('INSERT INTO t (name, score, data) VALUES (?, ?, ?)', null, 2, null);
      const rows = db.all('SELECT * FROM t ORDER BY id');
      expect(rows).toHaveLength(2);
      expect(rows[0]).toMatchObject({ id: 1, name: 'سارا', score: 1.5 });
      expect(Array.from(rows[0]?.['data'] as Uint8Array)).toEqual([1, 2, 3]);
      expect(rows[1]).toMatchObject({ name: null, score: 2, data: null });
      expect(db.get('SELECT name FROM t WHERE id = ?', 99)).toBeUndefined();
      expect(db.prepare('UPDATE t SET score = score + 1').run().changes).toBe(2);
    });

    it('enforces foreign keys', () => {
      const db = open();
      setup(db);
      expect(() =>
        db.run('INSERT INTO child (id, parent_id) VALUES (?, ?)', 'c', 'missing'),
      ).toThrow();
    });

    it('commits and rolls back transactions', () => {
      const db = open();
      setup(db);
      db.transaction(() => db.run('INSERT INTO t (name) VALUES (?)', 'a'));
      expect(() =>
        db.transaction(() => {
          db.run('INSERT INTO t (name) VALUES (?)', 'b');
          throw new Error('boom');
        }),
      ).toThrow('boom');
      expect(db.all('SELECT name FROM t').map((r) => r['name'])).toEqual(['a']);
      expect(db.inTransaction).toBe(false);
    });

    it('rolls back only the inner part of a nested transaction', () => {
      const db = open();
      setup(db);
      db.transaction(() => {
        db.run('INSERT INTO t (name) VALUES (?)', 'outer');
        try {
          db.transaction(() => {
            db.run('INSERT INTO t (name) VALUES (?)', 'inner');
            throw new Error('inner failure');
          });
        } catch {
          // expected
        }
        expect(db.inTransaction).toBe(true);
      });
      expect(db.all('SELECT name FROM t').map((r) => r['name'])).toEqual(['outer']);
    });

    it('rejects asynchronous transaction callbacks', () => {
      const db = open();
      setup(db);
      expect(() => db.transaction(() => Promise.resolve(1))).toThrow(/synchronous/);
      expect(db.inTransaction).toBe(false);
    });

    it('writes a consistent online backup', async () => {
      const db = open();
      setup(db);
      db.run('INSERT INTO t (name) VALUES (?)', 'kept');
      const tmp = tempDir();
      cleanups.push(tmp.cleanup);
      const target = join(tmp.dir, 'backup copy.db');
      await db.backup(target);
      expect(existsSync(target)).toBe(true);
      const copy = openDriver(name, target, { readOnly: true });
      try {
        expect(copy.get('SELECT name FROM t')).toMatchObject({ name: 'kept' });
      } finally {
        copy.close();
      }
    });

    it('refuses writes when opened read-only', () => {
      const tmp = tempDir();
      cleanups.push(tmp.cleanup);
      const file = join(tmp.dir, 'ro.db');
      const rw = openDriver(name, file);
      setup(rw);
      rw.close();
      const ro = openDriver(name, file, { readOnly: true });
      cleanups.push(() => ro.close());
      expect(() => ro.run('INSERT INTO t (name) VALUES (?)', 'x')).toThrow();
    });
  });
}
