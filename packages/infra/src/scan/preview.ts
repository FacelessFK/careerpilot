import { createHash } from 'node:crypto';
import { lstatSync, readdirSync, realpathSync, type Stats } from 'node:fs';
import { join } from 'node:path';
import ignore, { type Ignore } from 'ignore';
import { CareerPilotError, isTestFile, languageOf } from '@careerpilot/core';
import { isInside } from '../paths.js';
import { readSmallTextFile } from './read.js';
import { categorize, directoryExclusion, fileExclusion, looksLikeBrowserProfile } from './rules.js';
import {
  DEFAULT_SCAN_LIMITS,
  MAX_SCAN_LIMITS,
  type ExcludedEntry,
  type ExclusionReason,
  type IncludedFile,
  type ScanLimits,
  type ScanPreview,
} from './types.js';

const MAX_IGNORE_FILE_BYTES = 64 * 1024;

export function effectiveLimits(requested: Partial<ScanLimits> = {}): ScanLimits {
  const out = { ...DEFAULT_SCAN_LIMITS };
  for (const key of Object.keys(out) as (keyof ScanLimits)[]) {
    const v = requested[key];
    if (v === undefined) continue;
    if (!Number.isInteger(v) || v < 1) {
      throw new CareerPilotError('VALIDATION', `Scan limit ${key} must be a positive integer`);
    }
    out[key] = Math.min(v, MAX_SCAN_LIMITS[key]);
  }
  return out;
}

interface IgnoreLayer {
  /** Directory (relative, forward slashes, '' for root) the rules apply to. */
  base: string;
  ig: Ignore;
  source: 'gitignore' | 'careerpilotignore';
}

function relativeTo(base: string, rel: string): string {
  return base ? rel.slice(base.length + 1) : rel;
}

function ignoredBy(layers: IgnoreLayer[], rel: string, isDir: boolean): ExclusionReason | null {
  for (const layer of layers) {
    if (layer.base && !rel.startsWith(layer.base + '/')) continue;
    const target = relativeTo(layer.base, rel) + (isDir ? '/' : '');
    if (target && layer.ig.ignores(target)) return layer.source;
  }
  return null;
}

/**
 * Builds a scan preview: which files would be read and which are excluded, and why.
 *
 * The preview reads directory listings and the project's .gitignore / .careerpilotignore files
 * only. No other file content is read. Symbolic links are never followed; every path stays
 * inside the registered root.
 */
export function previewScan(
  rootPath: string,
  expectedRealPath: string,
  requested: Partial<ScanLimits> = {},
): ScanPreview {
  const limits = effectiveLimits(requested);
  let rootReal: string;
  try {
    rootReal = realpathSync.native(rootPath);
  } catch {
    throw new CareerPilotError('NOT_FOUND', `Project folder not found: ${rootPath}`);
  }
  if (!samePath(rootReal, expectedRealPath)) {
    throw new CareerPilotError(
      'UNSAFE_PATH',
      `The project folder now resolves to ${rootReal}, not ${expectedRealPath} as registered. It may have been moved or replaced by a link. Unregister and register it again.`,
    );
  }
  const rootStat = lstatSync(rootReal);
  if (!rootStat.isDirectory()) {
    throw new CareerPilotError('UNSAFE_PATH', `Not a folder: ${rootReal}`);
  }

  const included: IncludedFile[] = [];
  const excluded: ExcludedEntry[] = [];
  const ignoreFilesRead: string[] = [];
  let includedBytes = 0;
  let entries = 0;
  let truncated = false;
  let hasGitDirectory = false;

  const layers: IgnoreLayer[] = [];
  const loadIgnore = (dirRel: string, name: string, source: IgnoreLayer['source']) => {
    const rel = dirRel ? `${dirRel}/${name}` : name;
    const text = readSmallTextFile(rootReal, rel, MAX_IGNORE_FILE_BYTES);
    if (text === null) return;
    ignoreFilesRead.push(rel);
    layers.push({ base: dirRel, ig: ignore().add(text), source });
  };
  // .git/info/exclude applies like a root .gitignore.
  loadIgnore('.git/info', 'exclude', 'gitignore');
  const exclude = layers.pop();
  if (exclude) layers.push({ ...exclude, base: '' });
  loadIgnore('', '.careerpilotignore', 'careerpilotignore');

  const walk = (dirRel: string, depth: number) => {
    const dirAbs = dirRel ? join(rootReal, ...dirRel.split('/')) : rootReal;
    let names: string[];
    try {
      names = readdirSync(dirAbs).sort();
    } catch {
      excluded.push({ path: dirRel || '.', kind: 'directory', reason: 'unreadable' });
      return;
    }
    if (dirRel && looksLikeBrowserProfile(names)) {
      excluded.push({ path: dirRel, kind: 'directory', reason: 'sensitive_directory' });
      return;
    }
    if (names.includes('.gitignore')) loadIgnore(dirRel, '.gitignore', 'gitignore');
    for (const name of names) {
      const rel = dirRel ? `${dirRel}/${name}` : name;
      entries++;
      if (entries > limits.maxEntries) {
        truncated = true;
        excluded.push({ path: dirRel || '.', kind: 'directory', reason: 'entry_limit' });
        return;
      }
      const abs = join(dirAbs, name);
      let st: Stats;
      try {
        st = lstatSync(abs);
      } catch {
        excluded.push({ path: rel, kind: 'other', reason: 'unreadable' });
        continue;
      }
      if (!isInside(rootReal, abs)) {
        excluded.push({ path: rel, kind: 'other', reason: 'outside_root' });
        continue;
      }
      if (st.isSymbolicLink()) {
        excluded.push({ path: rel, kind: 'other', reason: 'symlink' });
        continue;
      }
      if (st.isDirectory()) {
        if (!dirRel && name === '.git') hasGitDirectory = true;
        const reason = directoryExclusion(name) ?? ignoredBy(layers, rel, true);
        if (reason) {
          excluded.push({ path: rel, kind: 'directory', reason });
          continue;
        }
        if (depth + 1 > limits.maxDepth) {
          truncated = true;
          excluded.push({ path: rel, kind: 'directory', reason: 'depth_limit' });
          continue;
        }
        walk(rel, depth + 1);
        if (entries > limits.maxEntries) return;
        continue;
      }
      if (!st.isFile()) {
        excluded.push({ path: rel, kind: 'other', reason: 'special_file' });
        continue;
      }
      const reason = fileExclusion(name) ?? ignoredBy(layers, rel, false);
      if (reason) {
        excluded.push({ path: rel, kind: 'file', reason });
        continue;
      }
      if (st.size > limits.maxFileBytes) {
        excluded.push({ path: rel, kind: 'file', reason: 'too_large' });
        continue;
      }
      if (included.length >= limits.maxFiles) {
        truncated = true;
        excluded.push({ path: rel, kind: 'file', reason: 'file_limit' });
        continue;
      }
      if (includedBytes + st.size > limits.maxTotalBytes) {
        truncated = true;
        excluded.push({ path: rel, kind: 'file', reason: 'total_bytes_limit' });
        continue;
      }
      includedBytes += st.size;
      included.push({
        path: rel,
        size: st.size,
        category: categorize(rel, isTestFile, (p) => languageOf(p) !== undefined),
      });
    }
  };
  walk('', 0);
  // Layers added inside walk are scoped by base, so order does not matter for correctness.

  const byReason: Partial<Record<ExclusionReason, number>> = {};
  for (const e of excluded) byReason[e.reason] = (byReason[e.reason] ?? 0) + 1;
  const byCategory: ScanPreview['totals']['byCategory'] = {};
  for (const f of included) byCategory[f.category] = (byCategory[f.category] ?? 0) + 1;
  return {
    rootPath,
    rootRealPath: rootReal,
    limits,
    included,
    excluded,
    totals: {
      includedFiles: included.length,
      includedBytes,
      excludedEntries: excluded.length,
      byReason,
      byCategory,
    },
    truncated,
    ignoreFilesRead,
    hasGitDirectory,
    previewHash: previewHashOf(included),
  };
}

export function previewHashOf(files: readonly IncludedFile[]): string {
  const h = createHash('sha256');
  for (const f of files) h.update(`${f.path}\u0000${f.size}\n`);
  return h.digest('hex');
}

export function samePath(a: string, b: string): boolean {
  return process.platform === 'win32' || process.platform === 'darwin'
    ? a.toLowerCase() === b.toLowerCase()
    : a === b;
}
