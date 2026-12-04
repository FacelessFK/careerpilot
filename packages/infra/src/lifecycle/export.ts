import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { zipSync, type Zippable } from 'fflate';
import { APP_VERSION, EXPORT_FORMAT_VERSION } from '@careerpilot/core';
import type { SqlDriver, SqlRow } from '../db/driver.js';
import { schemaVersion } from '../db/migrations.js';
import { ensurePrivateDir, makePrivateFile, type DataPaths } from '../paths.js';
import { fileTimestamp, sha256 } from '../system.js';
import { dumpTable, userTables } from './tables.js';

export const EXPORT_FORMAT = 'careerpilot-export';

export interface ExportManifest {
  format: typeof EXPORT_FORMAT;
  formatVersion: number;
  appVersion: string;
  schemaVersion: number;
  createdAt: string;
  tables: Record<string, number>;
  documents: { path: string; bytes: number; sha256: string }[];
  dataSha256: string;
}

export interface ExportData {
  tables: Record<string, SqlRow[]>;
}

function listFiles(dir: string): string[] {
  if (!existsSync(dir)) return [];
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listFiles(full));
    else if (entry.isFile()) out.push(full);
    // Symlinks and special files are skipped on purpose.
  }
  return out.sort();
}

/** Builds a zipped, versioned JSON bundle of all user data plus the documents folder. */
export function buildExport(
  db: SqlDriver,
  paths: DataPaths,
  now: Date = new Date(),
): {
  zip: Uint8Array;
  manifest: ExportManifest;
} {
  const data: ExportData = { tables: {} };
  const counts: Record<string, number> = {};
  db.transaction(() => {
    for (const table of userTables(db)) {
      const rows = dumpTable(db, table);
      data.tables[table] = rows;
      counts[table] = rows.length;
    }
  });
  const dataJson = new TextEncoder().encode(JSON.stringify(data, null, 2));
  const files: Zippable = {};
  const documents: ExportManifest['documents'] = [];
  for (const file of listFiles(paths.documents)) {
    const rel = relative(paths.documents, file).split(sep).join('/');
    const bytes = readFileSync(file);
    documents.push({ path: rel, bytes: bytes.length, sha256: sha256(bytes) });
    files[`documents/${rel}`] = new Uint8Array(bytes);
  }
  const manifest: ExportManifest = {
    format: EXPORT_FORMAT,
    formatVersion: EXPORT_FORMAT_VERSION,
    appVersion: APP_VERSION,
    schemaVersion: schemaVersion(db),
    createdAt: now.toISOString(),
    tables: counts,
    documents,
    dataSha256: sha256(dataJson),
  };
  files['manifest.json'] = new TextEncoder().encode(JSON.stringify(manifest, null, 2));
  files['data.json'] = dataJson;
  return { zip: zipSync(files, { level: 6, mtime: now }), manifest };
}

export function defaultExportPath(paths: DataPaths): string {
  return join(paths.root, 'exports', `careerpilot-export-${fileTimestamp()}.zip`);
}

/** Writes an export bundle. The file is readable only by the current user on macOS/Linux. */
export function writeExport(
  db: SqlDriver,
  paths: DataPaths,
  outFile?: string,
): { path: string; bytes: number; manifest: ExportManifest } {
  const { zip, manifest } = buildExport(db, paths);
  if (outFile === undefined) {
    outFile = defaultExportPath(paths);
    ensurePrivateDir(dirname(outFile));
  } else {
    // Never change permissions of a folder the user chose; only create it if missing.
    mkdirSync(dirname(outFile), { recursive: true });
  }
  writeFileSync(outFile, zip, { mode: 0o600, flag: 'wx' });
  makePrivateFile(outFile);
  return { path: outFile, bytes: statSync(outFile).size, manifest };
}
