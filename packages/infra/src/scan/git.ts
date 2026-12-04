import { promises as fsp, lstatSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import git from 'isomorphic-git';
import type { GitSummary } from '@careerpilot/core';
import { isInside } from '../paths.js';

/**
 * Hardened, read-only git metadata reader.
 *
 * CareerPilot never runs the `git` program on a user's repository. It reads the .git folder
 * with isomorphic-git, a pure JavaScript implementation, through a filesystem adapter that:
 * - only allows reads, and only inside the repository's own .git folder;
 * - refuses symbolic links and paths that resolve elsewhere (for example object alternates);
 * - throws on every write method.
 *
 * As a result no hooks, fsmonitor commands, filters, textconv drivers, credential helpers,
 * pagers or other configured programs can run, and nothing touches the network (isomorphic-git
 * only uses the network when given an HTTP client, which CareerPilot never passes). Commit
 * messages are never read into the result; only counts, dates and the user's own authorship.
 */

export interface GitReadOptions {
  /** The user's author email addresses (matched case-insensitively). */
  identities: readonly string[];
  maxCommits?: number;
  /** Refuse repositories whose pack files exceed this many bytes in total. */
  maxPackBytes?: number;
  /** Stop after this many milliseconds. */
  timeoutMs?: number;
}

const DEFAULTS = { maxCommits: 10_000, maxPackBytes: 512 * 1024 * 1024, timeoutMs: 30_000 };

function enoent(path: string): NodeJS.ErrnoException {
  const e = new Error(`ENOENT: not available to CareerPilot: ${path}`) as NodeJS.ErrnoException;
  e.code = 'ENOENT';
  return e;
}

function erofs(): NodeJS.ErrnoException {
  const e = new Error('EROFS: CareerPilot opens repositories read-only') as NodeJS.ErrnoException;
  e.code = 'EROFS';
  return e;
}

/** Read-only filesystem adapter jailed to one .git folder. Exported for tests. */
export function jailedGitFs(gitDirReal: string) {
  const check = async (path: string): Promise<string> => {
    const abs = resolve(path);
    if (!isInside(gitDirReal, abs)) throw enoent(path);
    let st;
    try {
      st = await fsp.lstat(abs);
    } catch {
      throw enoent(path);
    }
    if (st.isSymbolicLink()) throw enoent(path);
    const real = await fsp.realpath(abs).catch(() => abs);
    if (!isInside(gitDirReal, real)) throw enoent(path);
    return abs;
  };
  const deny = () => Promise.reject(erofs());
  return {
    promises: {
      readFile: async (path: string, options?: unknown) =>
        fsp.readFile(await check(path), options as Parameters<typeof fsp.readFile>[1]),
      readdir: async (path: string) => fsp.readdir(await check(path)),
      stat: async (path: string) => fsp.lstat(await check(path)),
      lstat: async (path: string) => fsp.lstat(await check(path)),
      readlink: (path: string) => Promise.reject(enoent(path)),
      writeFile: deny,
      unlink: deny,
      mkdir: deny,
      rmdir: deny,
      symlink: deny,
      chmod: deny,
      rm: deny,
      rename: deny,
    },
  };
}

/** Removes credentials, query strings and fragments from a remote URL. */
export function sanitizeRemoteUrl(url: string): string | null {
  const trimmed = url.trim();
  const scp = /^(?:[^@/\s]+@)?([A-Za-z0-9.-]+):(?!\/\/)([^\s]+)$/.exec(trimmed);
  if (scp?.[1] && scp[2]) return `${scp[1]}:${scp[2].split('?')[0] ?? ''}`;
  try {
    const u = new URL(trimmed);
    if (!['https:', 'http:', 'ssh:', 'git:'].includes(u.protocol)) return null;
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return null;
  }
}

function emptySummary(note: string): GitSummary {
  return {
    available: false,
    note,
    branch: null,
    headCommit: null,
    commitsCounted: 0,
    truncated: false,
    firstCommitAt: null,
    lastCommitAt: null,
    authorCount: 0,
    userCommits: 0,
    userFirstCommitAt: null,
    userLastCommitAt: null,
    remotes: [],
  };
}

function packBytes(gitDirReal: string): number {
  const packDir = join(gitDirReal, 'objects', 'pack');
  let total = 0;
  try {
    for (const name of readdirSync(packDir)) {
      const st = lstatSync(join(packDir, name));
      if (st.isFile()) total += st.size;
    }
  } catch {
    return 0;
  }
  return total;
}

export async function readGitSummary(
  rootReal: string,
  options: GitReadOptions,
): Promise<GitSummary> {
  const opts = { ...DEFAULTS, ...options };
  const gitPath = join(rootReal, '.git');
  let st;
  try {
    st = lstatSync(gitPath);
  } catch {
    return emptySummary('Not a git repository (no .git folder).');
  }
  if (st.isSymbolicLink()) return emptySummary('.git is a symbolic link; skipped.');
  if (st.isFile()) {
    return emptySummary(
      '.git is a file (a linked worktree or submodule); git metadata was skipped.',
    );
  }
  if (!st.isDirectory()) return emptySummary('.git is not a folder; skipped.');
  const gitDirReal = realpathSync.native(gitPath);
  if (!isInside(rootReal, gitDirReal))
    return emptySummary('.git resolves outside the project; skipped.');
  if (!statSync(join(gitDirReal, 'HEAD'), { throwIfNoEntry: false })) {
    return emptySummary('.git has no HEAD; skipped.');
  }
  const packs = packBytes(gitDirReal);
  if (packs > opts.maxPackBytes) {
    return emptySummary(
      `The repository history is ${Math.round(packs / 1024 / 1024)} MB, over the ${Math.round(opts.maxPackBytes / 1024 / 1024)} MB limit; git metadata was skipped.`,
    );
  }
  const fs = jailedGitFs(gitDirReal);
  const base = { fs, dir: rootReal, gitdir: gitDirReal };
  const work = async (): Promise<GitSummary> => {
    const branch =
      (await git.currentBranch({ ...base, test: true }).catch(() => undefined)) ?? null;
    const headCommit = await git.resolveRef({ ...base, ref: 'HEAD' }).catch(() => null);
    if (!headCommit) return { ...emptySummary('The repository has no commits.'), branch };
    const commits = await git.log({ ...base, ref: 'HEAD', depth: opts.maxCommits + 1 });
    const truncated = commits.length > opts.maxCommits;
    const counted = commits.slice(0, opts.maxCommits);
    const identities = new Set(opts.identities.map((e) => e.trim().toLowerCase()).filter(Boolean));
    const authors = new Set<string>();
    const times: number[] = [];
    const userTimes: number[] = [];
    for (const c of counted) {
      const email = c.commit.author.email.trim().toLowerCase();
      authors.add(email);
      const t = c.commit.author.timestamp * 1000;
      times.push(t);
      if (identities.has(email)) userTimes.push(t);
    }
    const iso = (t: number | undefined) => (t === undefined ? null : new Date(t).toISOString());
    const remotes = (await git.listRemotes(base).catch(() => []))
      .map((r) => ({ name: r.remote, url: sanitizeRemoteUrl(r.url) }))
      .filter((r): r is { name: string; url: string } => r.url !== null)
      .slice(0, 10);
    return {
      available: true,
      note: truncated ? `Only the latest ${opts.maxCommits} commits were counted.` : null,
      branch,
      headCommit,
      commitsCounted: counted.length,
      truncated,
      firstCommitAt: iso(Math.min(...times)),
      lastCommitAt: iso(Math.max(...times)),
      authorCount: authors.size,
      userCommits: userTimes.length,
      userFirstCommitAt: userTimes.length ? iso(Math.min(...userTimes)) : null,
      userLastCommitAt: userTimes.length ? iso(Math.max(...userTimes)) : null,
      remotes,
    };
  };
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<GitSummary>((resolvePromise) => {
    timer = setTimeout(
      () =>
        resolvePromise(
          emptySummary(
            `Reading git history took longer than ${opts.timeoutMs / 1000} seconds; skipped.`,
          ),
        ),
      opts.timeoutMs,
    );
  });
  try {
    return await Promise.race([
      work().catch((error: unknown) =>
        emptySummary(
          `Git metadata could not be read safely (${error instanceof Error ? error.message.slice(0, 160) : 'unknown error'}).`,
        ),
      ),
      timeout,
    ]);
  } finally {
    clearTimeout(timer);
  }
}
