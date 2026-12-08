import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { extractDocx, extractPdf } from '@careerpilot/infra';
import { testCli, type TestCli } from './test-support.js';

let cli: TestCli;

const JOB = `Senior Backend Engineer

Requirements:
- 4+ years of experience with TypeScript and Node.js
- Strong PostgreSQL skills
- Experience with Kafka

Nice to have:
- Redis

Remote, full-time.`;

async function ok(...args: string[]): Promise<string> {
  const r = await cli.run(...args);
  if (r.code !== 0)
    throw new Error(`careerpilot ${args.join(' ')} exited ${r.code}\n${r.out}\n${r.err}`);
  return r.out;
}

/** Answers the approval prompt with the code printed just before it. */
const typeShownCode = (out: string) =>
  /Type ([A-Z0-9]{4}) to approve/g.exec(out.slice(out.lastIndexOf('Type ')))?.[1] ?? '';

const idOf = (out: string, pattern: RegExp) => {
  const m = pattern.exec(out);
  if (!m?.[1]) throw new Error(`no id in:\n${out}`);
  return m[1];
};

beforeEach(async () => {
  cli = testCli();
  await ok('setup', '--non-interactive', '--name', 'Sara Ahmadi');
  await ok('profile', 'set', '--email', 'sara@example.com', '--city', 'Tehran', '--country', 'IR');
  await ok(
    'experience',
    'add',
    '--employer',
    'Digikala',
    '--title',
    'Backend Developer',
    '--start',
    '2021-03',
    '--current',
    '--description',
    'Built order APIs in TypeScript and Node.js on PostgreSQL.',
    '--locale',
    'en',
  );
  for (const s of ['TypeScript', 'PostgreSQL', 'Redis']) await ok('skill', 'add', s);
  await ok('language', 'set', 'en', 'c1');
  await ok(
    'achievement',
    'add',
    '--text',
    'Cut API response time by 40% with Redis caching.',
    '--locale',
    'en',
  );
});
afterEach(() => cli.cleanup());

describe('manual job intake', () => {
  it('adds pasted text and a file, deduplicates and analyses requirements', async () => {
    const out = await ok('jobs', 'add', '--text', JOB, '--company', 'Acme');
    expect(out).toMatch(/Job added/);
    expect(out).toMatch(/GAP\s+\[must\] Experience with Kafka/);
    expect(out).toMatch(/eligibility.*not checked/i);
    const file = join(cli.root, 'job.txt');
    writeFileSync(file, JOB);
    expect(await ok('jobs', 'add', '--file', file)).toMatch(/already/i);
    const list = JSON.parse(await ok('jobs', 'list', '--json')) as { company: string }[];
    expect(list).toHaveLength(1);
    expect(list[0]?.company).toBe('Acme');
  });

  it('reads a pasted job from the terminal until END', async () => {
    cli.interactive = true;
    cli.answers = [...JOB.split('\n'), 'END'];
    expect(await ok('jobs', 'add')).toMatch(/Job added/);
  });

  it('refuses URLs that point at this computer or the local network', async () => {
    for (const url of ['http://127.0.0.1/job', 'http://192.168.1.1/job', 'file:///etc/passwd']) {
      const r = await cli.run('jobs', 'add', '--url', url);
      expect(r.code, url).not.toBe(0);
    }
    expect(JSON.parse(await ok('jobs', 'list', '--json'))).toEqual([]);
  });
});

describe('resume workspace', () => {
  it('creates master and tailored drafts, compares them and exports drafts as drafts', async () => {
    const master = idOf(await ok('resume', 'master', '--locale', 'en'), /Created (\w+)/);
    const job = idOf(await ok('jobs', 'add', '--text', JOB, '--company', 'Acme'), /^(\w{8})/m);
    const tailored = await ok('resume', 'tailor', job, '--locale', 'en');
    expect(tailored).toMatch(/Job requirements not covered[\s\S]*Kafka/);
    const tid = idOf(tailored, /Created (\w+)/);
    const view = await ok('resume', 'view', tid);
    expect(view).toMatch(/c1: Built order APIs/);
    expect(view).toMatch(/← experience description/);
    const diff = await ok('resume', 'diff', master, tid);
    expect(diff).toMatch(/\+ SKILLS/);

    const md = await ok('resume', 'export', tid, '--format', 'md');
    expect(md).toMatch(/Draft export written: .*resume-acme-en-v1-draft\.md/);
    const file = idOf(md, /written: (.*\.md)/);
    expect(readFileSync(file, 'utf8')).toMatch(/DRAFT - not approved/);
    expect(await ok('resume', 'history', tid)).toMatch(/exported.*md draft/);
  });

  it('approves only in an interactive terminal with the typed code; then exports final', async () => {
    const id = idOf(await ok('resume', 'master', '--locale', 'en'), /Created (\w+)/);
    const refused = await cli.run('resume', 'review', id);
    expect(refused.code).toBe(8);
    expect(refused.err).toMatch(/resume review needs an interactive terminal/);

    cli.interactive = true;
    cli.env = { CLAUDECODE: '1' };
    const inAgent = await cli.run('resume', 'review', id);
    expect(inAgent.code).toBe(8);
    expect(inAgent.err).toMatch(/AI agent session \(found CLAUDECODE\)/);
    cli.env = {};

    cli.answers = ['a', 'WRONG', 'a', typeShownCode];
    const out = await ok('resume', 'review', id);
    expect(out).toMatch(/Code did not match. Not approved./);
    expect(out).toMatch(/Done: 1 approved/);
    expect(await ok('resume', 'history', id)).toMatch(/approved\s+by you \(CLI\)/);

    const docx = await ok('resume', 'export', id, '--format', 'docx');
    expect(docx).toMatch(/Final export written: .*resume-master-en-v1\.docx/);
    const docxFile = idOf(docx, /written: (.*\.docx)/);
    const text = extractDocx(readFileSync(docxFile)).text;
    expect(text).toMatch(/Cut API response time by 40% with Redis caching/);
    expect(text).not.toMatch(/DRAFT/);
    const pdf = await ok('resume', 'export', id, '--format', 'pdf');
    const pdfFile = idOf(pdf, /written: (.*\.pdf)/);
    expect((await extractPdf(readFileSync(pdfFile))).text).toMatch(/Digikala/);
    // Exporting again never overwrites.
    const again = await ok('resume', 'export', id, '--format', 'pdf');
    expect(idOf(again, /written: (.*\.pdf)/)).not.toBe(pdfFile);
    expect(existsSync(pdfFile)).toBe(true);
  });

  it('a profile change after approval makes the export a draft again', async () => {
    const id = idOf(await ok('resume', 'master', '--locale', 'en'), /Created (\w+)/);
    cli.interactive = true;
    cli.answers = ['a', typeShownCode];
    await ok('resume', 'review', id);
    cli.interactive = false;
    const [exp] = JSON.parse(await ok('experience', 'list', '--json')) as { id: string }[];
    await ok('experience', 'update', exp!.id, '--title', 'Lead Backend Developer');
    const check = await cli.run('resume', 'check', id);
    expect(check.out + check.err).toMatch(/changed/i);
    const out = await ok('resume', 'export', id, '--format', 'md');
    expect(out).toMatch(/Draft export written/);
  });

  it('rejects and reopens with an audit trail', async () => {
    const id = idOf(await ok('resume', 'master', '--locale', 'en'), /Created (\w+)/);
    cli.interactive = true;
    cli.answers = ['r', 'too long'];
    expect(await ok('resume', 'review', id)).toMatch(/Rejected/);
    cli.interactive = false;
    await ok('resume', 'reopen', id);
    const history = await ok('resume', 'history', id);
    expect(history).toMatch(/rejected.*\(too long\)/);
    expect(history).toMatch(/reopened/);
  });

  it('creates a cover letter draft from facts and the job', async () => {
    const job = idOf(await ok('jobs', 'add', '--text', JOB, '--company', 'Acme'), /^(\w{8})/m);
    const out = await ok('cover-letter', 'create', job, '--locale', 'en');
    expect(out).toMatch(/cover letter for Senior Backend Engineer at Acme/);
    expect(out).toMatch(/Dear Acme hiring team/);
    expect(out).toMatch(/Checks: all passed/);
  });

  it('refuses the Persian PDF unless the experimental spike is asked for', async () => {
    await ok('language', 'set', 'fa', 'native');
    const id = idOf(await ok('resume', 'master', '--locale', 'fa'), /Created (\w+)/);
    const r = await cli.run('resume', 'export', id, '--format', 'pdf');
    expect(r.code).toBe(2);
    expect(r.err).toMatch(/Persian PDF is not supported yet/);
    expect(await ok('resume', 'export', id, '--format', 'docx')).toMatch(/fa-v1-draft\.docx/);
  });
});
