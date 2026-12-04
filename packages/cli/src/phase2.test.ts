import { mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openCareerPilot } from '@careerpilot/infra';
import { approvalCode, AI_HOST_ENV_MARKERS, hostMarkers } from './commands/evidence.js';
import { testCli, type TestCli } from './test-support.js';

let cli: TestCli;
let project: string;

beforeEach(async () => {
  cli = testCli();
  project = join(cli.root, 'work', 'shop api');
  mkdirSync(join(project, 'src'), { recursive: true });
  writeFileSync(
    join(project, 'package.json'),
    JSON.stringify({ name: 'shop', dependencies: { express: '^5.0.0', mongoose: '^8.0.0' } }),
  );
  writeFileSync(
    join(project, 'src', 'server.ts'),
    "import express from 'express';\napp.get('/a', h);\napp.get('/b', h);\n",
  );
  writeFileSync(join(project, '.env'), 'SECRET=abcdefghijklmnop');
  await ok('setup', '--non-interactive', '--name', 'Sara Ahmadi');
  await ok('projects', 'add', project, '--name', 'shop');
});
afterEach(() => cli.cleanup());

async function ok(...args: string[]): Promise<string> {
  const r = await cli.run(...args);
  if (r.code !== 0)
    throw new Error(`careerpilot ${args.join(' ')} exited ${r.code}\n${r.out}\n${r.err}`);
  return r.out;
}

function snapshot(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      const st = statSync(p);
      out.push(`${p}:${st.size}:${st.mtimeMs}`);
      if (st.isDirectory()) walk(p);
    }
  };
  walk(dir);
  return out.sort();
}

/** Answers the approval prompt with the code printed just before it. */
const typeShownCode = (out: string) =>
  /Type ([A-Z0-9]{4}) to approve/g.exec(out.slice(out.lastIndexOf('Type ')))?.[1] ?? '';

describe('project scanning', () => {
  it('previews without reading and lists exclusions', async () => {
    const out = await ok('projects', 'preview', 'shop', '--all');
    expect(out).toMatch(/Nothing has been read yet/);
    expect(out).toMatch(/src\/server\.ts/);
    expect(out).toMatch(/\.env {2}\[secret\]/);
  });

  it('needs consent: refuses without a terminal or the exact phrase', async () => {
    const r = await cli.run('projects', 'scan', 'shop');
    expect(r.code).toBe(8);
    expect(r.err).toMatch(/--confirm "scan shop"/);
    const wrong = await cli.run('projects', 'scan', 'shop', '--confirm', 'yes');
    expect(wrong.code).toBe(2);
    cli.interactive = true;
    cli.answers = ['no'];
    const cancelled = await cli.run('projects', 'scan', 'shop');
    expect(cancelled.err).toMatch(/cancelled/);
    expect(JSON.parse(await ok('evidence', 'list', '--json'))).toEqual([]);
  });

  it('scans read-only, stores a report and proposes evidence', async () => {
    const before = snapshot(project);
    cli.interactive = true;
    cli.answers = ['scan shop'];
    const out = await ok('projects', 'scan', 'shop');
    expect(out).toMatch(/Nothing in the project was changed or executed/);
    expect(out).toMatch(/Nothing is approved yet/);
    expect(snapshot(project)).toEqual(before);
    const report = await ok('projects', 'report', 'shop', '--files');
    expect(report).toMatch(/\[observed\/high\] Express/);
    expect(report).toMatch(/\[inferred\/medium\] MongoDB/);
    expect(report).toMatch(/\.env {2}\[secret\]/);
    expect(report).not.toMatch(/abcdefghijklmnop/);
    const items = JSON.parse(await ok('evidence', 'list', '--json')) as { status: string }[];
    expect(items.length).toBeGreaterThan(2);
    expect(items.every((i) => i.status === 'proposed')).toBe(true);
  });

  it('rescans keep decisions and the scan is recorded with its consent', async () => {
    await ok('projects', 'scan', 'shop', '--confirm', 'scan shop');
    await ok('projects', 'scan', 'shop', '--confirm', 'scan shop');
    const ctx = openCareerPilot({ dataDir: cli.home });
    try {
      const scans = ctx.scans.list();
      expect(scans).toHaveLength(2);
      expect(scans[0]?.consent.method).toBe('confirm_flag');
      const keys = ctx.evidence.list().map((i) => i.dedupeKey);
      expect(new Set(keys).size).toBe(keys.length);
    } finally {
      ctx.close();
    }
  });

  it('sets AI sharing with a disclosure', async () => {
    const out = await ok('projects', 'share', 'shop', 'summary');
    expect(out).toMatch(/now "summary"/);
    expect(out).toMatch(/may be sent to its provider/);
    expect((await cli.run('projects', 'share', 'shop', 'everything')).code).toBe(2);
  });
});

describe('careerpilot review', () => {
  beforeEach(async () => {
    await ok('projects', 'scan', 'shop', '--confirm', 'scan shop');
  });

  it('refuses without an interactive terminal', async () => {
    const r = await cli.run('review');
    expect(r.code).toBe(8);
    expect(r.err).toMatch(/interactive terminal/);
  });

  it('refuses inside AI agent shells', async () => {
    cli.interactive = true;
    for (const marker of ['CLAUDECODE', 'CODEX_SANDBOX', 'CODEX_THREAD_ID']) {
      cli.env = { [marker]: '1' };
      const r = await cli.run('review');
      expect(r.code, marker).toBe(8);
      expect(r.err).toMatch(/AI agent session/);
    }
  });

  it('approves only with the typed code and logs the decision', async () => {
    cli.interactive = true;
    cli.answers = ['a', 'WRONG', 'a', typeShownCode, 'n', 'q'];
    const out = await ok('review');
    expect(out).toMatch(/Code did not match. Not approved./);
    expect(out).toMatch(/Approved /);
    const approved = JSON.parse(await ok('evidence', 'list', '--status', 'approved', '--json')) as {
      subject: string;
    }[];
    expect(approved).toHaveLength(1);
    const history = await ok('review', '--history');
    expect(history).toMatch(/approved\s+by user_cli/);
    expect(history).toMatch(/terminal check passed/);
  });

  it('edits return items to proposed; rejects are recorded', async () => {
    cli.interactive = true;
    cli.answers = [
      'e',
      'My Express work',
      'I built the REST API with Express.',
      '',
      'Lead developer',
      'r',
      'not mine',
      'q',
    ];
    await ok('review');
    const list = JSON.parse(await ok('evidence', 'list', '--json')) as {
      subject: string;
      status: string;
      edited: boolean;
      userNote: string;
    }[];
    const edited = list.find((i) => i.subject === 'My Express work');
    expect(edited).toMatchObject({ status: 'rejected', edited: true, userNote: 'Lead developer' });
    const history = await ok('review', '--history');
    expect(history).toMatch(/edited/);
    expect(history).toMatch(/rejected .*reason: not mine/);
  });

  it('shows skills by evidence strength', async () => {
    cli.interactive = true;
    cli.answers = ['a', typeShownCode, 'y', 'q'];
    await ok('review');
    const skills = await ok('evidence', 'skills');
    expect(skills).toMatch(/verified/);
    const profile = await ok('profile', 'show');
    expect(profile.length).toBeGreaterThan(0);
  });
});

describe('resume import', () => {
  it('imports Markdown, proposes items and applies an approved experience', async () => {
    const file = join(cli.root, 'رزومه.md');
    writeFileSync(
      file,
      '# Sara Ahmadi\nsara@example.com\n\n## Experience\n### Backend Developer at Digikala\nMar 2021 - Present\n- Go and PostgreSQL\n\n## Skills\nGo, Docker\n',
    );
    const out = await ok('resume', 'import', file);
    expect(out).toMatch(/Imported رزومه\.md \(markdown\)/);
    expect(out).toMatch(/Nothing is added to your profile until you approve it/);
    const items = JSON.parse(await ok('evidence', 'list', '--kind', 'profile', '--json')) as {
      subject: string;
      id: string;
    }[];
    expect(items.map((i) => i.subject)).toContain('Backend Developer at Digikala');
    cli.interactive = true;
    // Review in creation order: contact (skip), experience (approve).
    cli.answers = ['s', 'a', typeShownCode, 'q'];
    await ok('review', '--kind', 'profile');
    const profile = await ok('profile', 'show');
    expect(profile).toMatch(/Backend Developer/);
    expect(profile).toMatch(/Digikala/);
    expect(await ok('review', '--history')).toMatch(/applied/);
    expect(await ok('resume', 'list')).toMatch(/markdown/);
    const [imported] = JSON.parse(await ok('resume', 'list', '--json')) as { id: string }[];
    expect(await ok('resume', 'show', imported!.id)).toMatch(/ {3}1 {2}# Sara Ahmadi/);
  });

  it('reports invalid files clearly', async () => {
    const file = join(cli.root, 'cv.pdf');
    writeFileSync(file, 'not a pdf');
    const r = await cli.run('resume', 'import', file);
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/not a PDF/);
  });
});

describe('approval helpers', () => {
  it('codes are random and use an unambiguous alphabet', () => {
    const codes = new Set(Array.from({ length: 50 }, () => approvalCode()));
    expect(codes.size).toBeGreaterThan(40);
    for (const c of codes) expect(c).toMatch(/^[A-HJ-NP-Z2-9]{4}$/);
  });

  it('detects AI host markers', () => {
    expect(hostMarkers({ CLAUDECODE: '1', PATH: '/bin' })).toEqual(['CLAUDECODE']);
    expect(hostMarkers({ CLAUDECODE: '' })).toEqual([]);
    expect(AI_HOST_ENV_MARKERS).toContain('CODEX_SANDBOX');
  });
});
