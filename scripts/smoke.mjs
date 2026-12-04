// End-to-end smoke test of an installed checkout, used by CI on every OS:
// runs the built CLI as a user would and performs a real MCP stdio handshake.
// Uses a throwaway CAREERPILOT_HOME so it never touches real user data.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';

const entry = resolve('packages/cli/dist/bin.js');
if (!existsSync(entry)) {
  console.error('Build first: npm run build');
  process.exit(1);
}
const home = mkdtempSync(join(tmpdir(), 'careerpilot smoke ✓ '));
const env = { ...process.env, CAREERPILOT_HOME: home, CI: '1' };

function cli(...args) {
  const r = spawnSync(process.execPath, [entry, ...args], { env, encoding: 'utf8' });
  if (r.status !== 0) {
    console.error(`careerpilot ${args.join(' ')} failed (${r.status})\n${r.stdout}\n${r.stderr}`);
    process.exit(1);
  }
  return r.stdout;
}

try {
  cli('setup', '--non-interactive', '--name', 'Smoke Test', '--locale', 'en');
  cli('doctor');
  cli('profile', 'text', 'summary', '--locale', 'en', '--text', 'Backend developer');
  cli(
    'profile',
    'text',
    'summary',
    '--locale',
    'fa',
    '--text',
    'توسعه‌دهنده بک‌اند',
    '--translation-of',
    'en',
  );
  cli('skill', 'add', 'TypeScript', '--level', 'advanced');
  const project = join(home, '..', `careerpilot-smoke-project-${process.pid}`);
  mkdirSync(project, { recursive: true });
  cli('projects', 'add', project, '--name', 'smoke-project');
  const exportPath = join(home, 'exports', 'smoke.zip');
  cli('export', '--output', exportPath);
  cli('restore', exportPath, '--confirm', 'replace my careerpilot data');
  rmSync(project, { recursive: true, force: true });

  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [entry, 'mcp'],
    env: { ...env },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'careerpilot-smoke', version: '0.0.0' });
  await client.connect(transport);
  const tools = await client.listTools();
  const names = tools.tools.map((t) => t.name).sort();
  console.log('MCP tools:', names.join(', '));
  const result = await client.callTool({
    name: 'get_candidate_profile',
    arguments: { locale: 'fa' },
  });
  if (result.isError)
    throw new Error('get_candidate_profile failed: ' + JSON.stringify(result.content));
  const profile = result.structuredContent;
  if (profile?.profile?.fullName !== 'Smoke Test')
    throw new Error('Unexpected profile: ' + JSON.stringify(profile));
  if (profile.profile.summary.text !== 'توسعه‌دهنده بک‌اند')
    throw new Error('Persian summary missing');
  await client.close();
  console.log('Smoke test passed.');
} finally {
  rmSync(home, { recursive: true, force: true });
}
