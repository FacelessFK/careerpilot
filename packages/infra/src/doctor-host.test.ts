import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findOnPath, runDoctor } from './doctor.js';
import {
  claudeMcpAddArgs,
  displayCommand,
  mcpJsonSnippet,
  mcpLaunch,
  CLAUDE_DENY_RULES,
  AGENT_INSTRUCTIONS,
  CODEX_RULES,
  codexMcpAddArgs,
  codexTomlSnippet,
  tomlString,
} from './host-setup.js';
import { createLogger } from './logger.js';
import { openCareerPilot } from './runtime.js';
import { tempDir } from './test-support/tmp.js';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

function setupDir() {
  const tmp = tempDir();
  cleanups.push(tmp.cleanup);
  const dataDir = join(tmp.dir, 'data');
  const entry = join(tmp.dir, 'bin.js');
  writeFileSync(entry, '');
  return { root: tmp.dir, dataDir, entry, appRoot: join(tmp.dir, 'app') };
}

describe('doctor', () => {
  it('reports a healthy installation', () => {
    const { dataDir, entry, appRoot } = setupDir();
    const ctx = openCareerPilot({ dataDir, create: true });
    ctx.service.updateProfile({ fullName: 'A' });
    ctx.close();
    const checks = runDoctor({
      dataDir,
      appRoot,
      entryScript: entry,
      nodeVersion: 'v24.15.0',
      env: { PATH: '' },
    });
    expect(checks.filter((c) => c.status === 'fail')).toEqual([]);
    expect(checks.find((c) => c.id === 'schema')?.status).toBe('ok');
    expect(checks.find((c) => c.id === 'profile')?.status).toBe('ok');
    expect(checks.find((c) => c.id === 'encryption')?.detail).toMatch(/BitLocker.*FileVault.*LUKS/);
  });

  it('fails on an old Node.js and a missing data directory', () => {
    const { dataDir, entry, appRoot } = setupDir();
    const checks = runDoctor({
      dataDir,
      appRoot,
      entryScript: entry,
      nodeVersion: 'v22.12.0',
      env: {},
    });
    expect(checks.find((c) => c.id === 'node')?.status).toBe('fail');
    expect(checks.find((c) => c.id === 'data-dir')?.status).toBe('fail');
  });

  it('warns about a missing profile and missing project folders, and fails a missing entry script', () => {
    const { root, dataDir, appRoot } = setupDir();
    const project = join(root, 'proj');
    mkdirSync(project);
    const ctx = openCareerPilot({ dataDir, create: true });
    ctx.service.registerProjectFolder(
      { name: 'gone', path: join(root, 'gone') },
      { path: join(root, 'gone'), realPath: join(root, 'gone') },
    );
    ctx.close();
    const checks = runDoctor({ dataDir, appRoot, entryScript: join(root, 'missing.js'), env: {} });
    expect(checks.find((c) => c.id === 'profile')?.status).toBe('warn');
    expect(checks.find((c) => c.id === 'projects')?.detail).toContain('gone');
    expect(checks.find((c) => c.id === 'mcp-entry')?.status).toBe('fail');
  });

  it('flags a data directory inside the app checkout', () => {
    const { root, entry } = setupDir();
    const dataDir = join(root, 'app', 'data');
    mkdirSync(dataDir, { recursive: true });
    const checks = runDoctor({ dataDir, appRoot: join(root, 'app'), entryScript: entry, env: {} });
    expect(checks.find((c) => c.id === 'data-dir')?.status).toBe('fail');
  });

  it('finds executables on PATH without running them', () => {
    const { root } = setupDir();
    const bin = join(root, 'bin');
    mkdirSync(bin);
    const name = process.platform === 'win32' ? 'claude.exe' : 'claude';
    writeFileSync(join(bin, name), '');
    if (process.platform !== 'win32') chmodSync(join(bin, name), 0o755);
    expect(findOnPath('claude', { PATH: bin, PATHEXT: '.EXE' })?.toLowerCase()).toBe(
      join(bin, name).toLowerCase(),
    );
    expect(findOnPath('nope', { PATH: bin, PATHEXT: '.EXE' })).toBeUndefined();
  });
});

describe('AI host setup', () => {
  const launch = mcpLaunch(
    '/opt/career pilot/packages/cli/dist/bin.js',
    '/home/s/my data',
    '/usr/bin/node',
  );

  it('launches node with absolute paths and a fixed argument array', () => {
    expect(launch).toEqual({
      command: '/usr/bin/node',
      args: ['/opt/career pilot/packages/cli/dist/bin.js', 'mcp'],
      env: { CAREERPILOT_HOME: '/home/s/my data' },
    });
  });

  it('builds a claude mcp add command where --env is never followed by the server name', () => {
    const args = claudeMcpAddArgs(launch, 'user');
    expect(args).toEqual([
      'mcp',
      'add',
      '--env',
      'CAREERPILOT_HOME=/home/s/my data',
      '--transport',
      'stdio',
      '--scope',
      'user',
      'careerpilot',
      '--',
      '/usr/bin/node',
      '/opt/career pilot/packages/cli/dist/bin.js',
      'mcp',
    ]);
  });

  it('builds a codex mcp add command with the server name before --env and the launch after --', () => {
    const args = codexMcpAddArgs(launch);
    expect(args.slice(0, 3)).toEqual(['mcp', 'add', 'careerpilot']);
    const sep = args.indexOf('--');
    expect(args.slice(3, sep)).toEqual([
      '--env',
      `CAREERPILOT_HOME=${launch.env.CAREERPILOT_HOME ?? ''}`,
    ]);
    expect(args.slice(sep + 1)).toEqual([launch.command, ...launch.args]);
  });

  it('escapes TOML strings, including Windows paths, quotes, control characters and Persian text', () => {
    expect(tomlString('C:\\Program Files\\node.exe')).toBe('"C:\\\\Program Files\\\\node.exe"');
    expect(tomlString('a"b')).toBe('"a\\"b"');
    expect(tomlString('x\ny\u0007')).toBe('"x\\u000ay\\u0007"');
    expect(tomlString('/home/کاربر/داده')).toBe('"/home/کاربر/داده"');
    const snippet = codexTomlSnippet({
      command: '/usr/bin/node',
      args: ['/opt/my "app"/bin.js', 'mcp'],
      env: { CAREERPILOT_HOME: '/d' },
    });
    expect(snippet).toBe(
      [
        '[mcp_servers.careerpilot]',
        'command = "/usr/bin/node"',
        'args = ["/opt/my \\"app\\"/bin.js", "mcp"]',
        '',
        '[mcp_servers.careerpilot.env]',
        'CAREERPILOT_HOME = "/d"',
        '',
      ].join('\n'),
    );
  });

  it('ships Codex rules that forbid approval and destructive commands', () => {
    expect(CODEX_RULES).toContain('pattern = ["careerpilot", ["review", "delete", "restore"]]');
    expect(CODEX_RULES).toContain('"npm", "run", "careerpilot", "--"');
    expect(CODEX_RULES.match(/decision = "forbidden"/g)).toHaveLength(4);
    expect(CODEX_RULES).toContain('pattern = ["careerpilot", "resume", ["review", "reopen"]]');
  });

  it('produces a valid .mcp.json entry', () => {
    const parsed = JSON.parse(mcpJsonSnippet(launch));
    expect(parsed.mcpServers.careerpilot).toMatchObject({
      type: 'stdio',
      command: '/usr/bin/node',
    });
  });

  it('quotes display commands for the shell', () => {
    expect(displayCommand('claude', ["it's here", 'plain'], 'linux')).toBe(
      `claude 'it'\\''s here' plain`,
    );
    expect(displayCommand('claude', ['C:\\Program Files\\node.exe'], 'win32')).toBe(
      'claude "C:\\Program Files\\node.exe"',
    );
  });

  it('tells agents never to approve or delete', () => {
    expect(AGENT_INSTRUCTIONS).toMatch(/Never run `careerpilot review`/);
    expect(CLAUDE_DENY_RULES).toContain('Bash(careerpilot review:*)');
    expect(CLAUDE_DENY_RULES).toContain('Bash(careerpilot resume review:*)');
  });
});

describe('logger', () => {
  it('writes JSON lines at or above the level', () => {
    const lines: string[] = [];
    const log = createLogger('warn', (l) => lines.push(l));
    log.info('hidden');
    log.warn('shown', { n: 1 });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ level: 'warn', message: 'shown', n: 1 });
  });
});
