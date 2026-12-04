import { existsSync, mkdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  defaultDataDir,
  findEnclosingGitRoot,
  isInside,
  permissionBits,
  prepareDataDir,
  resolveDataDir,
} from './paths.js';
import { tempDir } from './test-support/tmp.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

describe('data directory', () => {
  it('uses OS-appropriate defaults', () => {
    expect(
      defaultDataDir({
        platform: 'win32',
        home: 'C:\\Users\\sara',
        env: { APPDATA: 'C:\\Users\\sara\\AppData\\Roaming' },
      }),
    ).toBe(join('C:\\Users\\sara\\AppData\\Roaming', 'CareerPilot'));
    expect(defaultDataDir({ platform: 'darwin', home: '/Users/sara', env: {} })).toBe(
      join('/Users/sara', 'Library', 'Application Support', 'CareerPilot'),
    );
    expect(defaultDataDir({ platform: 'linux', home: '/home/sara', env: {} })).toBe(
      join('/home/sara', '.local', 'share', 'careerpilot'),
    );
    expect(
      defaultDataDir({ platform: 'linux', home: '/home/sara', env: { XDG_DATA_HOME: '/data' } }),
    ).toBe(join('/data', 'careerpilot'));
    expect(
      defaultDataDir({ platform: 'linux', home: '/home/sara', env: { XDG_DATA_HOME: 'relative' } }),
    ).toBe(join('/home/sara', '.local', 'share', 'careerpilot'));
  });

  it('honours CAREERPILOT_HOME and requires it to be absolute', () => {
    const abs = resolve('/tmp/cp-profile-a');
    expect(
      resolveDataDir({ platform: process.platform, home: '/h', env: { CAREERPILOT_HOME: abs } }),
    ).toBe(abs);
    expect(() =>
      resolveDataDir({
        platform: process.platform,
        home: '/h',
        env: { CAREERPILOT_HOME: 'relative/dir' },
      }),
    ).toThrow(/absolute/);
  });

  it('creates a private data directory with its sub-folders', () => {
    const tmp = tempDir();
    cleanups.push(tmp.cleanup);
    const paths = prepareDataDir(join(tmp.dir, 'data'));
    for (const p of [paths.root, paths.documents, paths.backups, paths.logs])
      expect(existsSync(p)).toBe(true);
    if (process.platform !== 'win32') expect(permissionBits(paths.root)).toBe(0o700);
  });

  it('refuses a data directory inside the CareerPilot source folder', () => {
    const tmp = tempDir();
    cleanups.push(tmp.cleanup);
    expect(() => prepareDataDir(join(tmp.dir, 'repo', 'data'), join(tmp.dir, 'repo'))).toThrow(
      /inside the CareerPilot source/,
    );
  });

  it('detects enclosing Git working trees', () => {
    const tmp = tempDir();
    cleanups.push(tmp.cleanup);
    mkdirSync(join(tmp.dir, 'repo', '.git'), { recursive: true });
    mkdirSync(join(tmp.dir, 'repo', 'nested'), { recursive: true });
    expect(findEnclosingGitRoot(join(tmp.dir, 'repo', 'nested'))).toBe(join(tmp.dir, 'repo'));
  });

  it('checks containment without being fooled by prefixes', () => {
    expect(isInside('/a/b', '/a/b/c')).toBe(true);
    expect(isInside('/a/b', '/a/b')).toBe(true);
    expect(isInside('/a/b', '/a/bc')).toBe(false);
    expect(isInside('/a/b', '/a')).toBe(false);
  });
});
