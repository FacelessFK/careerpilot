import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { SqlDriver } from '../db/driver.js';
import { ensurePrivateDir, makePrivateFile, type DataPaths } from '../paths.js';
import { fileTimestamp } from '../system.js';

export interface BackupInfo {
  path: string;
  bytes: number;
  createdAt: string;
}

/** Writes a consistent online copy of the database into the backups folder. */
export async function createBackup(
  db: SqlDriver,
  paths: DataPaths,
  label = 'manual',
): Promise<BackupInfo> {
  ensurePrivateDir(paths.backups);
  const safeLabel = label.replace(/[^a-z0-9-]/gi, '').slice(0, 30) || 'manual';
  const file = join(paths.backups, `careerpilot-${fileTimestamp()}-${safeLabel}.db`);
  await db.backup(file);
  makePrivateFile(file);
  const stat = statSync(file);
  return { path: file, bytes: stat.size, createdAt: stat.mtime.toISOString() };
}

export function listBackups(paths: DataPaths): BackupInfo[] {
  let names: string[];
  try {
    names = readdirSync(paths.backups);
  } catch {
    return [];
  }
  return names
    .filter((n) => n.endsWith('.db'))
    .map((n) => {
      const path = join(paths.backups, n);
      const stat = statSync(path);
      return { path, bytes: stat.size, createdAt: stat.mtime.toISOString() };
    })
    .sort((a, b) => b.path.localeCompare(a.path));
}
