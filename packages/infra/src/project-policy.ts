import { realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, isAbsolute, join, parse, resolve, sep } from 'node:path';
import { CareerPilotError } from '@careerpilot/core';
import { isInside } from './paths.js';

/**
 * Folder names that must never be registered for scanning because they hold credentials,
 * browser profiles or OS secrets.
 */
const SENSITIVE_NAMES = new Set([
  '.ssh',
  '.gnupg',
  '.aws',
  '.azure',
  '.kube',
  '.docker',
  '.config',
  '.password-store',
  'keychains',
  '.mozilla',
  'google',
  'chrome',
  'chromium',
  'microsoft',
  'library',
  'appdata',
]);

export interface ResolvedProjectPath {
  path: string;
  realPath: string;
}

export interface PolicyContext {
  home?: string;
  /** The CareerPilot data directory; projects inside it are refused. */
  dataDir?: string;
}

/**
 * Checks a folder the user wants to register. Registration records consent only; nothing is
 * read. The folder must exist, be a directory, and not be a filesystem root, the home
 * directory itself, the CareerPilot data directory, or a known credential/profile location.
 */
export function resolveProjectPath(
  input: string,
  context: PolicyContext = {},
): ResolvedProjectPath {
  const home = resolve(context.home ?? homedir());
  const expanded =
    input === '~'
      ? home
      : input.startsWith('~/') || input.startsWith('~\\')
        ? join(home, input.slice(2))
        : input;
  const path = resolve(expanded);
  let realPath: string;
  try {
    realPath = realpathSync.native(path);
  } catch {
    throw new CareerPilotError('NOT_FOUND', `Folder not found: ${path}`);
  }
  if (!statSync(realPath).isDirectory()) {
    throw new CareerPilotError('UNSAFE_PATH', `Not a folder: ${path}`);
  }
  const refuse = (reason: string): never => {
    throw new CareerPilotError('UNSAFE_PATH', `Refusing to register ${path}: ${reason}`);
  };
  if (!isAbsolute(realPath)) refuse('path is not absolute');
  if (parse(realPath).root === realPath || parse(realPath).root === realPath + sep) {
    refuse('a filesystem root is too broad; choose a project folder');
  }
  const realHome = safeRealpath(home);
  if (isInside(realPath, realHome) && isInside(realHome, realPath))
    refuse('your home folder is too broad; choose a project folder');
  if (context.dataDir && isInside(safeRealpath(context.dataDir), realPath)) {
    refuse('it is inside the CareerPilot data directory');
  }
  if (context.dataDir && isInside(realPath, safeRealpath(context.dataDir))) {
    refuse('it contains the CareerPilot data directory');
  }
  const segments = realPath.split(/[\\/]+/).map((s) => s.toLowerCase());
  const homeSegments = realHome.split(/[\\/]+/).length;
  // Only inspect segments below the home folder, where per-user credential stores and
  // browser profiles live, so a parent folder that happens to be called "Library" elsewhere
  // on disk is not refused.
  const relevant = isInside(realHome, realPath) ? segments.slice(homeSegments) : [];
  const hit = relevant.find((s) => SENSITIVE_NAMES.has(s));
  if (hit) refuse(`"${hit}" folders can hold credentials or private profiles`);
  if (relevant.length === 1 && basename(realPath).startsWith('.')) {
    refuse('hidden folders directly in your home folder usually hold settings, not projects');
  }
  return { path, realPath };
}

function safeRealpath(p: string): string {
  try {
    return realpathSync.native(p);
  } catch {
    return resolve(p);
  }
}
