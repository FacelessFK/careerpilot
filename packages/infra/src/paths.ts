import { chmodSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { CareerPilotError } from '@careerpilot/core';

/** Environment variable that selects the data directory (and therefore the profile). */
export const HOME_ENV = 'CAREERPILOT_HOME';

export interface DataPaths {
  root: string;
  database: string;
  documents: string;
  backups: string;
  logs: string;
}

export interface PlatformInfo {
  platform: NodeJS.Platform;
  home: string;
  env: NodeJS.ProcessEnv;
}

export function currentPlatform(): PlatformInfo {
  return { platform: process.platform, home: homedir(), env: process.env };
}

/** OS-appropriate default data directory. */
export function defaultDataDir({ platform, home, env }: PlatformInfo): string {
  if (platform === 'win32') {
    const appData = env['APPDATA'] ?? join(home, 'AppData', 'Roaming');
    return join(appData, 'CareerPilot');
  }
  if (platform === 'darwin') {
    return join(home, 'Library', 'Application Support', 'CareerPilot');
  }
  const xdg = env['XDG_DATA_HOME'];
  const base = xdg && isAbsolute(xdg) ? xdg : join(home, '.local', 'share');
  return join(base, 'careerpilot');
}

/** Resolves the data directory: CAREERPILOT_HOME if set, else the OS default. */
export function resolveDataDir(info: PlatformInfo = currentPlatform()): string {
  const override = info.env[HOME_ENV]?.trim();
  if (override) {
    if (!isAbsolute(override)) {
      throw new CareerPilotError(
        'ENVIRONMENT',
        `${HOME_ENV} must be an absolute path (got "${override}")`,
      );
    }
    return resolve(override);
  }
  return defaultDataDir(info);
}

export function dataPaths(root: string): DataPaths {
  return {
    root,
    database: join(root, 'careerpilot.db'),
    documents: join(root, 'documents'),
    backups: join(root, 'backups'),
    logs: join(root, 'logs'),
  };
}

/** True when `child` is `parent` or inside it. */
export function isInside(parent: string, child: string): boolean {
  // Windows paths are case-insensitive.
  const norm = (p: string) =>
    process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p);
  const rel = relative(norm(parent), norm(child));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/**
 * Finds the nearest enclosing directory that contains a `.git` entry, if any.
 * Used to keep personal data out of Git working trees.
 */
export function findEnclosingGitRoot(start: string): string | undefined {
  let dir = resolve(start);
  for (;;) {
    if (existsSync(join(dir, '.git'))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

const isPosix = process.platform !== 'win32';

/** Creates a directory readable only by the current user (0700 on macOS/Linux). */
export function ensurePrivateDir(path: string): void {
  mkdirSync(path, { recursive: true, mode: 0o700 });
  if (isPosix) chmodSync(path, 0o700);
}

/** Restricts a file to the current user (0600 on macOS/Linux). No-op on Windows. */
export function makePrivateFile(path: string): void {
  if (isPosix && existsSync(path)) chmodSync(path, 0o600);
}

/** Returns permission bits for POSIX systems, or undefined on Windows. */
export function permissionBits(path: string): number | undefined {
  if (!isPosix) return undefined;
  return statSync(path).mode & 0o777;
}

/**
 * Validates and prepares a data directory. Refuses to place personal data inside the
 * CareerPilot source checkout.
 */
export function prepareDataDir(root: string, appRoot?: string): DataPaths {
  if (appRoot && isInside(appRoot, root)) {
    throw new CareerPilotError(
      'UNSAFE_PATH',
      `The data directory ${root} is inside the CareerPilot source folder. Personal data must live outside the repository. Unset ${HOME_ENV} or point it elsewhere.`,
    );
  }
  const paths = dataPaths(root);
  ensurePrivateDir(paths.root);
  ensurePrivateDir(paths.documents);
  ensurePrivateDir(paths.backups);
  ensurePrivateDir(paths.logs);
  return paths;
}
