import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { resolveProjectPath } from './project-policy.js';
import { tempDir } from './test-support/tmp.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

function sandbox() {
  const tmp = tempDir();
  cleanups.push(tmp.cleanup);
  const home = join(tmp.dir, 'home');
  const dataDir = join(home, 'cp-data');
  mkdirSync(dataDir, { recursive: true });
  return { root: tmp.dir, home, dataDir };
}

describe('project folder policy', () => {
  it('accepts a normal project folder, including spaces and Persian names', () => {
    const { home, dataDir } = sandbox();
    const project = join(home, 'code', 'پروژه من');
    mkdirSync(project, { recursive: true });
    const r = resolveProjectPath(project, { home, dataDir });
    expect(r.path).toBe(project);
    expect(r.realPath).toBe(realpathSync.native(project));
  });

  it('expands ~ to the home folder', () => {
    const { home, dataDir } = sandbox();
    mkdirSync(join(home, 'api'), { recursive: true });
    expect(resolveProjectPath('~/api', { home, dataDir }).path).toBe(join(home, 'api'));
  });

  it('refuses missing paths and files', () => {
    const { home, dataDir } = sandbox();
    expect(() => resolveProjectPath(join(home, 'missing'), { home, dataDir })).toThrow(/not found/);
    writeFileSync(join(home, 'file.txt'), 'x');
    expect(() => resolveProjectPath(join(home, 'file.txt'), { home, dataDir })).toThrow(
      /Not a folder/,
    );
  });

  it('refuses roots, the home folder and the data directory', () => {
    const { home, dataDir } = sandbox();
    const root = process.platform === 'win32' ? 'C:\\' : '/';
    expect(() => resolveProjectPath(root, { home, dataDir })).toThrow(/filesystem root/);
    expect(() => resolveProjectPath(home, { home, dataDir })).toThrow(/home folder/);
    expect(() => resolveProjectPath(dataDir, { home, dataDir })).toThrow(/data directory/);
  });

  it('refuses credential and profile folders', () => {
    const { home, dataDir } = sandbox();
    for (const dir of [
      '.ssh',
      '.aws',
      join('.config', 'thing'),
      join('Library', 'Keychains'),
      join('AppData', 'Local', 'Google'),
    ]) {
      mkdirSync(join(home, dir), { recursive: true });
      expect(() => resolveProjectPath(join(home, dir), { home, dataDir }), dir).toThrow(/Refusing/);
    }
  });

  it.skipIf(process.platform === 'win32')(
    'resolves symlinks to their real target and applies the policy to it',
    () => {
      const { home, dataDir } = sandbox();
      mkdirSync(join(home, '.ssh'), { recursive: true });
      symlinkSync(join(home, '.ssh'), join(home, 'innocent'));
      expect(() => resolveProjectPath(join(home, 'innocent'), { home, dataDir })).toThrow(/\.ssh/);
    },
  );
});
