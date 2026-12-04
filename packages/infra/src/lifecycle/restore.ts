import {
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  readSync,
  closeSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import { unzipSync } from 'fflate';
import { CareerPilotError, EXPORT_FORMAT_VERSION } from '@careerpilot/core';
import type { DriverName, SqlDriver } from '../db/driver.js';
import { openDriver } from '../db/open.js';
import {
  loadMigrations,
  migrate,
  migrationStatus,
  schemaVersion,
  type Migration,
} from '../db/migrations.js';
import { ensurePrivateDir, makePrivateFile, type DataPaths } from '../paths.js';
import { fileTimestamp, sha256 } from '../system.js';
import { EXPORT_FORMAT, type ExportData, type ExportManifest } from './export.js';
import {
  countRows,
  foreignKeyProblems,
  integrityProblems,
  quoteIdent,
  tableColumns,
  userTables,
} from './tables.js';

const MAX_UNZIPPED_BYTES = 1024 * 1024 * 1024; // 1 GiB guard against zip bombs
const SQLITE_HEADER = 'SQLite format 3\u0000';

export type RestoreKind = 'export' | 'sqlite';

export interface RestoreSummary {
  kind: RestoreKind;
  source: string;
  schemaVersion: number;
  appVersion: string | null;
  createdAt: string | null;
  tables: Record<string, number>;
  documents: number;
}

function detectKind(file: string): RestoreKind {
  const fd = openSync(file, 'r');
  try {
    const buf = Buffer.alloc(16);
    const n = readSync(fd, buf, 0, 16, 0);
    if (n >= 4 && buf[0] === 0x50 && buf[1] === 0x4b) return 'export';
    if (n === 16 && buf.toString('latin1') === SQLITE_HEADER) return 'sqlite';
  } finally {
    closeSync(fd);
  }
  throw new CareerPilotError(
    'VALIDATION',
    `${file} is neither a CareerPilot export (.zip) nor a backup (.db)`,
  );
}

interface ParsedExport {
  manifest: ExportManifest;
  data: ExportData;
  documents: Map<string, Uint8Array>;
}

/** Rejects absolute paths, drive letters and ".." so a crafted archive cannot escape. */
function safeRelativePath(name: string): string {
  if (
    name.includes('\0') ||
    name.startsWith('/') ||
    name.startsWith('\\') ||
    /^[A-Za-z]:/.test(name)
  ) {
    throw new CareerPilotError('VALIDATION', `Unsafe path in archive: ${name}`);
  }
  const parts = name.split(/[\\/]+/);
  if (parts.some((p) => p === '..' || p === '')) {
    throw new CareerPilotError('VALIDATION', `Unsafe path in archive: ${name}`);
  }
  return parts.join(sep);
}

function parseExport(file: string): ParsedExport {
  let total = 0;
  const entries = unzipSync(new Uint8Array(readFileSync(file)), {
    filter: (f) => {
      total += f.originalSize;
      if (total > MAX_UNZIPPED_BYTES) {
        throw new CareerPilotError('VALIDATION', 'Archive is too large to be a CareerPilot export');
      }
      return true;
    },
  });
  const manifestBytes = entries['manifest.json'];
  const dataBytes = entries['data.json'];
  if (!manifestBytes || !dataBytes) {
    throw new CareerPilotError('VALIDATION', 'Archive is missing manifest.json or data.json');
  }
  const manifest = JSON.parse(new TextDecoder().decode(manifestBytes)) as ExportManifest;
  if (manifest.format !== EXPORT_FORMAT) {
    throw new CareerPilotError('VALIDATION', 'Archive is not a CareerPilot export');
  }
  if (!Number.isInteger(manifest.formatVersion) || manifest.formatVersion > EXPORT_FORMAT_VERSION) {
    throw new CareerPilotError(
      'UNSUPPORTED_VERSION',
      `Export format ${String(manifest.formatVersion)} is newer than this CareerPilot supports (${EXPORT_FORMAT_VERSION}). Update CareerPilot first.`,
    );
  }
  if (sha256(dataBytes) !== manifest.dataSha256) {
    throw new CareerPilotError(
      'VALIDATION',
      'data.json does not match its checksum; the export is damaged',
    );
  }
  const documents = new Map<string, Uint8Array>();
  for (const [name, bytes] of Object.entries(entries)) {
    if (!name.startsWith('documents/') || name.endsWith('/')) continue;
    const rel = safeRelativePath(name.slice('documents/'.length));
    const listed = manifest.documents.find((d) => d.path === name.slice('documents/'.length));
    if (!listed || listed.sha256 !== sha256(bytes)) {
      throw new CareerPilotError('VALIDATION', `Document ${name} does not match the manifest`);
    }
    documents.set(rel, bytes);
  }
  const data = JSON.parse(new TextDecoder().decode(dataBytes)) as ExportData;
  if (typeof data !== 'object' || data === null || typeof data.tables !== 'object') {
    throw new CareerPilotError('VALIDATION', 'data.json has an unexpected shape');
  }
  return { manifest, data, documents };
}

/** Reads a restore source and reports what it contains, without changing anything. */
export function inspectRestoreSource(
  file: string,
  driver: DriverName,
  migrations: Migration[] = loadMigrations(),
): RestoreSummary {
  if (!existsSync(file)) throw new CareerPilotError('NOT_FOUND', `File not found: ${file}`);
  const kind = detectKind(file);
  const latest = migrations.length;
  if (kind === 'export') {
    const { manifest, documents } = parseExport(file);
    if (manifest.schemaVersion > latest) {
      throw new CareerPilotError(
        'UNSUPPORTED_VERSION',
        `This export uses schema version ${manifest.schemaVersion}; this CareerPilot knows up to ${latest}. Update CareerPilot first.`,
      );
    }
    return {
      kind,
      source: file,
      schemaVersion: manifest.schemaVersion,
      appVersion: manifest.appVersion,
      createdAt: manifest.createdAt,
      tables: manifest.tables,
      documents: documents.size,
    };
  }
  const db = openDriver(driver, file, { readOnly: true });
  try {
    const problems = integrityProblems(db);
    if (problems.length)
      throw new CareerPilotError('VALIDATION', 'Backup failed its integrity check', problems);
    const status = migrationStatus(db, migrations);
    if (status.newerThanApp) {
      throw new CareerPilotError(
        'UNSUPPORTED_VERSION',
        `This backup uses schema version ${status.current}; this CareerPilot knows up to ${status.latest}. Update CareerPilot first.`,
      );
    }
    const tables: Record<string, number> = {};
    for (const t of userTables(db)) tables[t] = countRows(db, t);
    return {
      kind,
      source: file,
      schemaVersion: status.current,
      appVersion: null,
      createdAt: null,
      tables,
      documents: 0,
    };
  } finally {
    db.close();
  }
}

function importRows(db: SqlDriver, data: ExportData): void {
  const known = new Set(userTables(db));
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    db.transaction(() => {
      for (const table of userTables(db)) {
        const rows = data.tables[table] ?? [];
        if (!Array.isArray(rows))
          throw new CareerPilotError('VALIDATION', `Table ${table} is not a list`);
        const columns = new Set(tableColumns(db, table));
        for (const row of rows) {
          const keys = Object.keys(row);
          const unknown = keys.filter((k) => !columns.has(k));
          if (unknown.length) {
            throw new CareerPilotError(
              'VALIDATION',
              `Unknown columns in ${table}: ${unknown.join(', ')}`,
            );
          }
          const values = keys.map((k) => {
            const v: unknown = row[k];
            if (v === null || typeof v === 'string' || typeof v === 'number') return v;
            throw new CareerPilotError('VALIDATION', `Unsupported value in ${table}.${k}`);
          });
          db.run(
            `INSERT INTO ${quoteIdent(table)} (${keys.map(quoteIdent).join(', ')}) VALUES (${keys.map(() => '?').join(', ')})`,
            ...values,
          );
        }
      }
      for (const table of Object.keys(data.tables)) {
        if (!known.has(table))
          throw new CareerPilotError('VALIDATION', `Unknown table in export: ${table}`);
      }
      const fk = foreignKeyProblems(db);
      if (fk.length) throw new CareerPilotError('VALIDATION', 'Export has broken references', fk);
    });
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
  }
}

export interface RestoreOptions {
  paths: DataPaths;
  driver: DriverName;
  migrations?: Migration[];
}

export interface RestoreResult extends RestoreSummary {
  /** Safety copy of the data that was replaced, if there was any. */
  preRestoreBackup: string | null;
  preRestoreDocuments: string | null;
  schemaVersionAfter: number;
}

/**
 * Restores a backup (.db) or export (.zip) into the data directory. The current database is
 * first copied to backups/ so the restore can be undone. All handles on the current database
 * must be closed by the caller. Exports from older releases are imported at their schema
 * version and then migrated forward.
 */
export async function restoreData(file: string, options: RestoreOptions): Promise<RestoreResult> {
  const migrations = options.migrations ?? loadMigrations();
  const summary = inspectRestoreSource(file, options.driver, migrations);
  const { paths } = options;
  ensurePrivateDir(paths.root);
  ensurePrivateDir(paths.backups);
  const stamp = fileTimestamp();
  const staging = join(paths.root, `.restore-staging-${stamp}`);
  ensurePrivateDir(staging);
  const stagingDb = join(staging, 'careerpilot.db');
  const stagingDocs = join(staging, 'documents');
  ensurePrivateDir(stagingDocs);
  try {
    if (summary.kind === 'sqlite') {
      copyFileSync(file, stagingDb);
    }
    const db = openDriver(options.driver, stagingDb);
    let after: number;
    try {
      if (summary.kind === 'export') {
        const parsed = parseExport(file);
        migrate(db, { migrations, targetVersion: parsed.manifest.schemaVersion });
        importRows(db, parsed.data);
        for (const [rel, bytes] of parsed.documents) {
          const target = normalize(join(stagingDocs, rel));
          if (!target.startsWith(stagingDocs + sep))
            throw new CareerPilotError('VALIDATION', `Unsafe path ${rel}`);
          mkdirSync(dirname(target), { recursive: true });
          writeFileSync(target, bytes, { mode: 0o600 });
        }
      }
      migrate(db, { migrations });
      const problems = [...integrityProblems(db), ...foreignKeyProblems(db)];
      if (problems.length)
        throw new CareerPilotError('VALIDATION', 'Restored data failed checks', problems);
      after = schemaVersion(db);
      db.exec('PRAGMA wal_checkpoint(TRUNCATE)');
      db.exec('PRAGMA journal_mode = DELETE');
    } finally {
      db.close();
    }

    let preRestoreBackup: string | null = null;
    if (existsSync(paths.database)) {
      const current = openDriver(options.driver, paths.database);
      try {
        preRestoreBackup = join(paths.backups, `careerpilot-${stamp}-pre-restore.db`);
        await current.backup(preRestoreBackup);
        makePrivateFile(preRestoreBackup);
      } finally {
        current.close();
      }
    }
    let preRestoreDocuments: string | null = null;
    if (summary.kind === 'export' && existsSync(paths.documents)) {
      preRestoreDocuments = join(paths.backups, `documents-${stamp}-pre-restore`);
      renameSync(paths.documents, preRestoreDocuments);
    }
    for (const suffix of ['-wal', '-shm', '']) rmSync(paths.database + suffix, { force: true });
    renameSync(stagingDb, paths.database);
    makePrivateFile(paths.database);
    if (summary.kind === 'export') renameSync(stagingDocs, paths.documents);
    ensurePrivateDir(paths.documents);
    return { ...summary, preRestoreBackup, preRestoreDocuments, schemaVersionAfter: after };
  } finally {
    rmSync(staging, { recursive: true, force: true });
  }
}
