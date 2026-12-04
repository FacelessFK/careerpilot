import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { strToU8, zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { openCareerPilot, type CareerPilotContext } from '../runtime.js';
import { tempDir, testDrivers } from '../test-support/tmp.js';
import { loadMigrations, migrate } from '../db/migrations.js';
import { openDriver } from '../db/open.js';
import { dataPaths } from '../paths.js';
import { createBackup, listBackups } from './backup.js';
import { DELETE_CONFIRMATION, deleteData, planDelete } from './delete.js';
import { buildExport, writeExport } from './export.js';
import { inspectRestoreSource, restoreData } from './restore.js';
import { sha256 } from '../system.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

function seeded(driver = testDrivers()[0] ?? 'node:sqlite'): CareerPilotContext {
  const tmp = tempDir();
  cleanups.push(tmp.cleanup);
  const ctx = openCareerPilot({ dataDir: join(tmp.dir, 'data'), create: true, driver });
  cleanups.push(() => ctx.close());
  const s = ctx.service;
  s.updateProfile({ fullName: 'Sara Ahmadi', defaultLocale: 'fa' });
  const e = s.addExperience({
    employerName: 'Digikala',
    title: 'Backend Developer',
    startDate: '2021-03',
    current: true,
  });
  s.addAchievement(
    { experienceId: e.id, metricValue: 40, metricUnit: '%' },
    { locale: 'fa', text: 'کاهش ۴۰٪ تاخیر' },
  );
  s.setText({
    entityType: 'profile',
    entityId: 'profile',
    field: 'summary',
    locale: 'en',
    text: 'Backend developer',
  });
  s.updateEligibility({ workFromCountry: 'IR', needsSponsorship: true });
  s.updatePreferences({ markets: ['iran', 'international'] });
  return ctx;
}

function snapshot(ctx: CareerPilotContext): string {
  const s = ctx.service;
  return JSON.stringify({
    profile: s.getProfile(),
    exp: s.listExperiences(),
    ach: s.listAchievements(),
    texts: s.listTexts(),
    elig: s.getEligibility(),
    prefs: s.getPreferences(),
  });
}

function otherDataDir(): string {
  const tmp = tempDir();
  cleanups.push(tmp.cleanup);
  return join(tmp.dir, 'restored');
}

for (const driver of testDrivers()) {
  describe(`backup, export and restore (${driver})`, () => {
    it('restores a backup into an empty data directory', async () => {
      const ctx = seeded(driver);
      const backup = await createBackup(ctx.db, ctx.paths);
      expect(listBackups(ctx.paths).map((b) => b.path)).toContain(backup.path);
      const target = dataPaths(otherDataDir());
      const result = await restoreData(backup.path, { paths: target, driver });
      expect(result.kind).toBe('sqlite');
      expect(result.preRestoreBackup).toBeNull();
      const restored = openCareerPilot({ dataDir: target.root, driver });
      cleanups.push(() => restored.close());
      expect(snapshot(restored)).toBe(snapshot(ctx));
    });

    it('round-trips an export with documents and keeps a safety copy of replaced data', async () => {
      const ctx = seeded(driver);
      mkdirSync(join(ctx.paths.documents, 'resumes'), { recursive: true });
      writeFileSync(join(ctx.paths.documents, 'resumes', 'رزومه.md'), '# Sara');
      const exported = writeExport(ctx.db, ctx.paths, join(otherDataDir(), 'export file.zip'));
      expect(exported.manifest.tables['profile']).toBe(1);
      expect(exported.manifest.documents).toHaveLength(1);
      const before = snapshot(ctx);

      ctx.service.updateProfile({ fullName: 'Changed' });
      ctx.close();
      const result = await restoreData(exported.path, { paths: ctx.paths, driver });
      expect(result.preRestoreBackup).not.toBeNull();
      expect(existsSync(result.preRestoreBackup ?? '')).toBe(true);
      expect(readFileSync(join(ctx.paths.documents, 'resumes', 'رزومه.md'), 'utf8')).toBe('# Sara');
      const reopened = openCareerPilot({ dataDir: ctx.paths.root, driver });
      cleanups.push(() => reopened.close());
      expect(snapshot(reopened)).toBe(before);
    });
  });
}

describe('restore safety', () => {
  it('imports an export from an older schema and migrates it forward', async () => {
    const tmp = tempDir();
    cleanups.push(tmp.cleanup);
    const real = loadMigrations();
    const future = [
      ...real,
      {
        version: real.length + 1,
        name: 'future',
        sql: 'ALTER TABLE profile ADD COLUMN pronouns TEXT;',
        checksum: 'f',
      },
    ];
    const ctx = seeded();
    const exported = buildExport(ctx.db, ctx.paths);
    const file = join(tmp.dir, 'old.zip');
    writeFileSync(file, exported.zip);
    const target = dataPaths(join(tmp.dir, 'new'));
    const result = await restoreData(file, {
      paths: target,
      driver: 'node:sqlite',
      migrations: future,
    });
    expect(result.schemaVersion).toBe(real.length);
    expect(result.schemaVersionAfter).toBe(real.length + 1);
    const db = openDriver('node:sqlite', target.database, { readOnly: true });
    try {
      expect(db.get('SELECT full_name, pronouns FROM profile')).toMatchObject({
        full_name: 'Sara Ahmadi',
        pronouns: null,
      });
    } finally {
      db.close();
    }
  });

  it('rejects exports and backups from newer releases', () => {
    const tmp = tempDir();
    cleanups.push(tmp.cleanup);
    const ctx = seeded();
    const { zip } = buildExport(ctx.db, ctx.paths);
    const file = join(tmp.dir, 'e.zip');
    writeFileSync(file, zip);
    expect(() => inspectRestoreSource(file, 'node:sqlite', loadMigrations().slice(0, 0))).toThrow(
      /Update CareerPilot/,
    );

    const dbFile = join(tmp.dir, 'future.db');
    const db = openDriver('node:sqlite', dbFile);
    migrate(db);
    db.run("INSERT INTO schema_migrations VALUES (99, 'future', 'x', 'now')");
    db.close();
    expect(() => inspectRestoreSource(dbFile, 'node:sqlite')).toThrow(/Update CareerPilot/);
  });

  it('rejects damaged, foreign and malicious archives', () => {
    const tmp = tempDir();
    cleanups.push(tmp.cleanup);
    const write = (name: string, files: Record<string, Uint8Array>) => {
      const p = join(tmp.dir, name);
      writeFileSync(p, zipSync(files));
      return p;
    };
    const data = strToU8(JSON.stringify({ tables: {} }));
    const manifest = (extra: object = {}) =>
      strToU8(
        JSON.stringify({
          format: 'careerpilot-export',
          formatVersion: 1,
          appVersion: '0.1.0',
          schemaVersion: 1,
          createdAt: 'x',
          tables: {},
          documents: [],
          dataSha256: sha256(data),
          ...extra,
        }),
      );

    expect(() =>
      inspectRestoreSource(
        write('tampered.zip', {
          'manifest.json': manifest({ dataSha256: 'bad' }),
          'data.json': data,
        }),
        'node:sqlite',
      ),
    ).toThrow(/damaged/);
    expect(() =>
      inspectRestoreSource(
        write('foreign.zip', { 'manifest.json': manifest({ format: 'other' }), 'data.json': data }),
        'node:sqlite',
      ),
    ).toThrow(/not a CareerPilot export/);
    expect(() =>
      inspectRestoreSource(
        write('newformat.zip', {
          'manifest.json': manifest({ formatVersion: 99 }),
          'data.json': data,
        }),
        'node:sqlite',
      ),
    ).toThrow(/newer/);
    expect(() =>
      inspectRestoreSource(
        write('slip.zip', {
          'manifest.json': manifest(),
          'data.json': data,
          'documents/../../evil.txt': strToU8('x'),
        }),
        'node:sqlite',
      ),
    ).toThrow(/Unsafe path|does not match/);
    writeFileSync(join(tmp.dir, 'random.bin'), 'hello world, not a database');
    expect(() => inspectRestoreSource(join(tmp.dir, 'random.bin'), 'node:sqlite')).toThrow(
      /neither/,
    );
  });

  it('rejects exports with unknown tables or columns without touching current data', async () => {
    const tmp = tempDir();
    cleanups.push(tmp.cleanup);
    const ctx = seeded();
    const before = snapshot(ctx);
    ctx.close();
    const data = strToU8(JSON.stringify({ tables: { profile: [{ id: 'profile', evil: 1 }] } }));
    const manifest = strToU8(
      JSON.stringify({
        format: 'careerpilot-export',
        formatVersion: 1,
        appVersion: '0.1.0',
        schemaVersion: 1,
        createdAt: 'x',
        tables: {},
        documents: [],
        dataSha256: sha256(data),
      }),
    );
    const file = join(tmp.dir, 'bad.zip');
    writeFileSync(file, zipSync({ 'manifest.json': manifest, 'data.json': data }));
    await expect(restoreData(file, { paths: ctx.paths, driver: 'node:sqlite' })).rejects.toThrow(
      /Unknown columns/,
    );
    const reopened = openCareerPilot({ dataDir: ctx.paths.root });
    cleanups.push(() => reopened.close());
    expect(snapshot(reopened)).toBe(before);
  });
});

describe('delete', () => {
  it('lists exactly what it will remove, then removes it', () => {
    const ctx = seeded();
    ctx.close();
    const plan = planDelete(ctx.paths);
    const names = plan.entries.map((e) => e.path);
    expect(names).toContain(ctx.paths.database);
    expect(names).toContain(ctx.paths.backups);
    expect(plan.totalBytes).toBeGreaterThan(0);
    deleteData(plan);
    expect(existsSync(ctx.paths.root)).toBe(false);
    expect(DELETE_CONFIRMATION).toBe('delete my careerpilot data');
  });

  it('can keep backups', async () => {
    const ctx = seeded();
    await createBackup(ctx.db, ctx.paths);
    ctx.close();
    const plan = planDelete(ctx.paths, true);
    expect(plan.entries.map((e) => e.path)).not.toContain(ctx.paths.backups);
    deleteData(plan);
    expect(existsSync(ctx.paths.backups)).toBe(true);
    expect(existsSync(ctx.paths.database)).toBe(false);
  });
});
