// End-to-end smoke test of an installed checkout, used by CI on every OS:
// runs the built CLI as a user would and performs a real MCP stdio handshake.
// Uses a throwaway CAREERPILOT_HOME so it never touches real user data.
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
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

function run(...args) {
  return spawnSync(process.execPath, [entry, ...args], { env, encoding: 'utf8' });
}

function cli(...args) {
  const r = run(...args);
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
  // Next to the checkout, not in the temp folder: on Windows the temp folder is under
  // AppData, which the project policy refuses (it can hold credentials).
  const project = join(resolve('..'), `careerpilot-smoke-project-${process.pid}`);
  mkdirSync(project, { recursive: true });
  mkdirSync(join(project, 'src'), { recursive: true });
  writeFileSync(
    join(project, 'package.json'),
    JSON.stringify({ name: 'smoke', dependencies: { express: '^5.0.0' } }),
  );
  writeFileSync(join(project, 'src', 'server.ts'), "import express from 'express';\n");
  writeFileSync(join(project, '.env'), 'SMOKE_SECRET=do-not-read-me-0123456789');
  cli('projects', 'add', project, '--name', 'smoke-project');

  // Phase 2: preview, consented read-only scan, evidence proposals, review guard, resume import.
  const preview = cli('projects', 'preview', 'smoke-project', '--all');
  if (!/\.env {2}\[secret\]/.test(preview)) throw new Error('.env was not excluded:\n' + preview);
  cli('projects', 'scan', 'smoke-project', '--confirm', 'scan smoke-project');
  const report = cli('projects', 'report', 'smoke-project', '--files');
  if (!/Express/.test(report)) throw new Error('Express not detected:\n' + report);
  if (report.includes('do-not-read-me')) throw new Error('Secret content leaked into the report');
  const items = JSON.parse(cli('evidence', 'list', '--json'));
  if (items.length === 0 || items.some((i) => i.status !== 'proposed'))
    throw new Error('Expected only proposed evidence: ' + JSON.stringify(items));
  const review = run('review');
  if (review.status === 0) throw new Error('review must refuse without a human terminal');
  const resume = join(home, 'resume.md');
  writeFileSync(resume, '# Smoke Test\n\n## Skills\nTypeScript, PostgreSQL\n');
  cli('resume', 'import', resume);

  // Phase 3: manual job intake, master and tailored drafts, checks, draft-only export, cover letter.
  cli(
    'experience',
    'add',
    '--employer',
    'Acme',
    '--title',
    'Backend Developer',
    '--start',
    '2022-01',
    '--current',
    '--description',
    'Built APIs in TypeScript.',
    '--locale',
    'en',
  );
  cli('language', 'set', 'fa', 'native');
  const jobText =
    'Backend Engineer\n\nRequirements:\n- 3+ years of TypeScript\n- PostgreSQL\n\nتمام وقت';
  const job = /^(\w{8})/m.exec(cli('jobs', 'add', '--text', jobText, '--company', 'Smoke Co'))?.[1];
  if (!job) throw new Error('jobs add printed no id');
  for (const locale of ['en', 'fa']) cli('resume', 'master', '--locale', locale);
  const tailored = /Created (\w+)/.exec(cli('resume', 'tailor', job, '--locale', 'en'))?.[1];
  if (!tailored) throw new Error('resume tailor printed no id');
  cli('resume', 'check', tailored);
  cli('cover-letter', 'create', job, '--locale', 'en');
  if (run('resume', 'review', tailored).status === 0)
    throw new Error('resume review must refuse without a human terminal');
  for (const format of ['md', 'docx', 'pdf']) {
    const out = cli('resume', 'export', tailored, '--format', format);
    if (!/Draft export written: .*-draft\./.test(out))
      throw new Error('An unapproved version must export as a draft:\n' + out);
  }

  const exportPath = join(home, 'exports', 'smoke.zip');
  cli('export', '--output', exportPath);
  cli('restore', exportPath, '--confirm', 'replace my careerpilot data');
  rmSync(project, { recursive: true, force: true });

  // stdout must carry nothing but JSON-RPC messages.
  const init = {
    jsonrpc: '2.0',
    id: 1,
    method: 'initialize',
    params: {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'raw', version: '0' },
    },
  };
  const raw = spawnSync(process.execPath, [entry, 'mcp'], {
    env,
    input: JSON.stringify(init) + '\n',
    encoding: 'utf8',
    timeout: 15000,
  });
  const lines = raw.stdout.split('\n').filter((l) => l.trim());
  if (lines.length === 0) throw new Error('MCP server wrote nothing to stdout');
  for (const line of lines) {
    const msg = JSON.parse(line);
    if (msg.jsonrpc !== '2.0') throw new Error('Non-protocol output on stdout: ' + line);
  }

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
  for (const forbidden of ['approve', 'export', 'fetch'])
    if (names.some((n) => n.includes(forbidden)))
      throw new Error(`MCP must not offer a tool that can ${forbidden}`);
  const context = await client.callTool({
    name: 'get_tailoring_context',
    arguments: { locale: 'en' },
  });
  if (context.isError || !context.structuredContent?.facts?.length)
    throw new Error('get_tailoring_context failed: ' + JSON.stringify(context.content));
  await client.close();
  console.log('Smoke test passed.');
} finally {
  rmSync(home, { recursive: true, force: true });
}
