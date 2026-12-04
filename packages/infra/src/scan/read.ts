import {
  closeSync,
  constants,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { join } from 'node:path';
import { isInside } from '../paths.js';
import { containsSecret } from './rules.js';
import type { ExclusionReason } from './types.js';

/** O_NOFOLLOW where the OS supports it (macOS, Linux); Windows relies on the lstat checks. */
const NOFOLLOW = typeof constants.O_NOFOLLOW === 'number' ? constants.O_NOFOLLOW : 0;

export type ReadResult =
  { ok: true; text: string; bytes: number } | { ok: false; reason: ExclusionReason };

/**
 * Reads one file inside the project root, read-only, with these checks:
 * - the relative path stays inside the root, and its real path does too (no symlinked parent);
 * - the file itself is not a symbolic link (lstat, plus O_NOFOLLOW on macOS/Linux);
 * - it is a regular file, and still the same file (device and inode) after opening;
 * - at most maxBytes are read; larger files are refused;
 * - binary content (NUL bytes) and content that looks like a secret are refused.
 *
 * The file is opened with O_RDONLY. Nothing is ever written, executed or followed.
 */
export function readIncludedFile(rootReal: string, rel: string, maxBytes: number): ReadResult {
  if (rel.split('/').some((s) => s === '..' || s === '') || rel.includes('\\')) {
    return { ok: false, reason: 'outside_root' };
  }
  const abs = join(rootReal, ...rel.split('/'));
  if (!isInside(rootReal, abs)) return { ok: false, reason: 'outside_root' };
  let before;
  try {
    before = lstatSync(abs);
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  if (before.isSymbolicLink()) return { ok: false, reason: 'symlink' };
  if (!before.isFile()) return { ok: false, reason: 'special_file' };
  try {
    if (!isInside(rootReal, realpathSync.native(abs))) return { ok: false, reason: 'outside_root' };
  } catch {
    return { ok: false, reason: 'unreadable' };
  }
  if (before.size > maxBytes) return { ok: false, reason: 'too_large' };
  let fd: number;
  try {
    fd = openSync(abs, constants.O_RDONLY | NOFOLLOW);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return { ok: false, reason: code === 'ELOOP' ? 'symlink' : 'unreadable' };
  }
  try {
    const st = fstatSync(fd);
    if (!st.isFile()) return { ok: false, reason: 'special_file' };
    if (process.platform !== 'win32' && (st.ino !== before.ino || st.dev !== before.dev)) {
      return { ok: false, reason: 'changed' };
    }
    if (st.size > maxBytes) return { ok: false, reason: 'too_large' };
    const buffer = Buffer.alloc(Math.min(st.size, maxBytes) + 1);
    let total = 0;
    for (;;) {
      const n = readSync(fd, buffer, total, buffer.length - total, null);
      if (n === 0) break;
      total += n;
      if (total > maxBytes) return { ok: false, reason: 'too_large' };
      if (total === buffer.length) break;
    }
    if (total > st.size) return { ok: false, reason: 'changed' };
    const bytes = buffer.subarray(0, total);
    if (bytes.subarray(0, 8000).includes(0)) return { ok: false, reason: 'binary' };
    const text = bytes.toString('utf8');
    if (containsSecret(text)) return { ok: false, reason: 'secret_content' };
    return { ok: true, text, bytes: total };
  } catch {
    return { ok: false, reason: 'unreadable' };
  } finally {
    closeSync(fd);
  }
}

/** Reads a small text file (an ignore file) with the same safety checks, or returns null. */
export function readSmallTextFile(rootReal: string, rel: string, maxBytes: number): string | null {
  const r = readIncludedFile(rootReal, rel, maxBytes);
  return r.ok ? r.text : null;
}
