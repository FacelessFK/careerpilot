import { existsSync, readdirSync, rmSync, rmdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import type { DataPaths } from '../paths.js';

export interface DeletePlanEntry {
  path: string;
  kind: 'file' | 'folder';
  bytes: number;
}

export interface DeletePlan {
  root: string;
  entries: DeletePlanEntry[];
  totalBytes: number;
  keepBackups: boolean;
}

function sizeOf(path: string): number {
  const stat = statSync(path, { throwIfNoEntry: false });
  if (!stat) return 0;
  if (!stat.isDirectory()) return stat.size;
  return readdirSync(path).reduce((sum, name) => sum + sizeOf(join(path, name)), 0);
}

/**
 * Lists exactly what `deleteData` will remove. Only CareerPilot's own data directory is
 * touched; registered project folders are never deleted or modified.
 */
export function planDelete(paths: DataPaths, keepBackups = false): DeletePlan {
  const entries: DeletePlanEntry[] = [];
  if (existsSync(paths.root)) {
    for (const name of readdirSync(paths.root).sort()) {
      const path = join(paths.root, name);
      if (keepBackups && path === paths.backups) continue;
      const stat = statSync(path);
      entries.push({ path, kind: stat.isDirectory() ? 'folder' : 'file', bytes: sizeOf(path) });
    }
  }
  return {
    root: paths.root,
    entries,
    totalBytes: entries.reduce((s, e) => s + e.bytes, 0),
    keepBackups,
  };
}

/** Deletes what the plan lists, then the data directory itself if it is empty. */
export function deleteData(plan: DeletePlan): void {
  for (const entry of plan.entries) rmSync(entry.path, { recursive: true, force: true });
  try {
    if (existsSync(plan.root) && readdirSync(plan.root).length === 0) rmdirSync(plan.root);
  } catch {
    // Leave the empty folder in place if the OS refuses (for example, it is open in a shell).
  }
}

/** The phrase the user must type to confirm deletion. */
export const DELETE_CONFIRMATION = 'delete my careerpilot data';
