import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CODEX_RULES, codexMcpAddArgs, codexTomlSnippet, mcpLaunch } from './host-setup.js';
import { tempDir } from './test-support/tmp.js';

/**
 * Integration tests against a real OpenAI Codex CLI. They run only when CAREERPILOT_TEST_CODEX
 * names the codex executable (or the @openai/codex package's bin/codex.js), and use a throwaway CODEX_HOME so the user's own Codex config is
 * never touched. No sign-in is needed: these commands only read and write config.toml.
 */
const codexBin = process.env['CAREERPILOT_TEST_CODEX'];

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()?.();
});

function codex(home: string, args: string[]): string {
  // A path to codex.js (the npm package entry) runs with this Node.js, which also works on Windows
  // where the npm shim is a .cmd file that cannot run without a shell.
  const [file, argv] = codexBin?.endsWith('.js')
    ? [process.execPath, [codexBin, ...args]]
    : [codexBin ?? 'codex', args];
  return execFileSync(file, argv, {
    env: { ...process.env, CODEX_HOME: home },
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 60_000,
  });
}

interface CodexServer {
  name: string;
  enabled: boolean;
  transport: { type: string; command: string; args: string[]; env: Record<string, string> };
}

describe.skipIf(!codexBin)('OpenAI Codex CLI (CAREERPILOT_TEST_CODEX)', () => {
  function setup() {
    const tmp = tempDir();
    cleanups.push(tmp.cleanup);
    const home = join(tmp.dir, 'codex home');
    mkdirSync(home);
    // Paths with a space, quotes and Persian letters catch quoting bugs.
    const launch = mcpLaunch(join(tmp.dir, 'app "x"', 'bin.js'), join(tmp.dir, 'داده من'));
    return { tmp, home, launch };
  }

  it('registers CareerPilot with codex mcp add and reads it back unchanged', () => {
    const { home, launch } = setup();
    codex(home, codexMcpAddArgs(launch));
    const got = JSON.parse(codex(home, ['mcp', 'get', 'careerpilot', '--json'])) as CodexServer;
    expect(got.name).toBe('careerpilot');
    expect(got.enabled).toBe(true);
    expect(got.transport).toMatchObject({
      type: 'stdio',
      command: launch.command,
      args: launch.args,
      env: launch.env,
    });
    expect(readFileSync(join(home, 'config.toml'), 'utf8')).toContain('[mcp_servers.careerpilot]');
  });

  it('accepts the printed config.toml snippet as the same server', () => {
    const { home, launch } = setup();
    writeFileSync(join(home, 'config.toml'), codexTomlSnippet(launch));
    const got = JSON.parse(codex(home, ['mcp', 'get', 'careerpilot', '--json'])) as CodexServer;
    expect(got.transport).toMatchObject({
      type: 'stdio',
      command: launch.command,
      args: launch.args,
      env: launch.env,
    });
  });

  it('parses the Codex rules and forbids approval and destructive commands', () => {
    const { tmp, home } = setup();
    const rules = join(tmp.dir, 'careerpilot.rules');
    writeFileSync(rules, CODEX_RULES);
    const check = (...cmd: string[]) =>
      (
        JSON.parse(codex(home, ['execpolicy', 'check', '--rules', rules, '--', ...cmd])) as {
          decision?: string;
        }
      ).decision;
    expect(check('careerpilot', 'review')).toBe('forbidden');
    expect(check('careerpilot', 'delete', '--yes')).toBe('forbidden');
    expect(check('careerpilot', 'restore', 'backup.zip')).toBe('forbidden');
    expect(check('npm', 'run', 'careerpilot', '--', 'review')).toBe('forbidden');
    expect(check('careerpilot', 'resume', 'review', 'abcd')).toBe('forbidden');
    expect(check('careerpilot', 'resume', 'reopen', 'abcd')).toBe('forbidden');
    expect(check('npm', 'run', 'careerpilot', '--', 'resume', 'review')).toBe('forbidden');
    expect(check('careerpilot', 'resume', 'view', 'abcd')).toBeUndefined();
    expect(check('careerpilot', 'evidence', 'list')).toBeUndefined();
  });
});
