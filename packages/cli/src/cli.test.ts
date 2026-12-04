import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { APP_VERSION } from '@careerpilot/core';
import { testCli, type TestCli } from './test-support.js';

let cli: TestCli;
beforeEach(() => {
  cli = testCli();
});
afterEach(() => cli.cleanup());

async function ok(...args: string[]): Promise<string> {
  const r = await cli.run(...args);
  if (r.code !== 0)
    throw new Error(`careerpilot ${args.join(' ')} exited ${r.code}\n${r.out}\n${r.err}`);
  return r.out;
}

describe('careerpilot CLI', () => {
  it('reports the version that matches every package manifest', async () => {
    expect((await ok('--version')).trim()).toBe(APP_VERSION);
    for (const manifest of [
      'package.json',
      'packages/core/package.json',
      'packages/infra/package.json',
      'packages/cli/package.json',
    ]) {
      const pkg = JSON.parse(
        readFileSync(new URL(`../../../${manifest}`, import.meta.url), 'utf8'),
      ) as { version: string };
      expect(pkg.version, manifest).toBe(APP_VERSION);
    }
  });

  it('asks the user to run setup first', async () => {
    const r = await cli.run('profile', 'show');
    expect(r.code).toBe(6);
    expect(r.err).toMatch(/npm run setup/);
  });

  it('sets up non-interactively and passes doctor', async () => {
    const out = await ok(
      'setup',
      '--non-interactive',
      '--name',
      'Sara Ahmadi',
      '--country',
      'ir',
      '--locale',
      'fa',
    );
    expect(out).toMatch(/Profile saved for Sara Ahmadi/);
    expect(out).toMatch(/BitLocker/);
    expect(out).toMatch(/claude mcp add/);
    expect(existsSync(join(cli.home, 'careerpilot.db'))).toBe(true);
    const doctor = JSON.parse(await ok('doctor', '--json')) as { ok: boolean };
    expect(doctor.ok).toBe(true);
  });

  it('runs interactive setup questions', async () => {
    cli.interactive = true;
    cli.ci = false;
    cli.answers = ['Ali Rezaei', 'ali@example.com', 'ir', 'fa'];
    const out = await ok('setup');
    expect(out).toMatch(/Full name: /);
    expect(out).toMatch(/Profile saved for Ali Rezaei/);
    const profile = JSON.parse(await ok('profile', 'show', '--json')) as {
      locale: string;
      profile: { email: string; countryCode: string };
    };
    expect(profile).toMatchObject({
      locale: 'fa',
      profile: { email: 'ali@example.com', countryCode: 'IR' },
    });
  });

  it('manages a bilingual profile end to end', async () => {
    await ok('setup', '--non-interactive', '--name', 'Sara Ahmadi', '--locale', 'en');
    await ok(
      'profile',
      'set',
      '--email',
      'sara@example.com',
      '--link',
      'GitHub=https://github.com/sara',
    );
    await ok('profile', 'text', 'headline', '--locale', 'en', '--text', 'Backend developer');
    await ok(
      'profile',
      'text',
      'headline',
      '--locale',
      'fa',
      '--text',
      'توسعه‌دهنده بک‌اند',
      '--translation-of',
      'en',
    );
    const added = await ok(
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
      'Built order APIs',
    );
    const expId = /experience ([0-9a-f]{8})/.exec(added)?.[1] ?? '';
    await ok(
      'achievement',
      'add',
      '--experience',
      expId,
      '--text',
      'Cut p95 latency by 40%',
      '--metric',
      '40',
      '--unit',
      '%',
    );
    await ok(
      'education',
      'add',
      '--institution',
      'University of Tehran',
      '--degree',
      'BSc',
      '--field',
      'Computer Engineering',
      '--start',
      '2014',
      '--end',
      '2018',
    );
    await ok('skill', 'add', 'postgres', '--level', 'advanced', '--years', '4');
    await ok('language', 'set', 'fa', 'native');
    await ok('language', 'set', 'en', 'C1');
    await ok(
      'text',
      'set',
      'experience',
      expId,
      'description',
      '--locale',
      'fa',
      '--text',
      'ای‌پی‌آی سفارش را ساختم',
      '--translation-of',
      'en',
    );

    const en = await ok('profile', 'show', '--locale', 'en');
    expect(en).toMatch(/Backend developer/);
    expect(en).toMatch(/Backend Developer — Digikala \(March 2021 – present\)/);
    expect(en).toMatch(/Cut p95 latency by 40%/);
    expect(en).toMatch(/PostgreSQL \(advanced\)/);
    const fa = await ok('profile', 'show', '--locale', 'fa');
    expect(fa).toMatch(/توسعه‌دهنده بک‌اند/);
    expect(fa).toMatch(/پستگرس/);
    expect(fa).toMatch(/اکنون/);

    const json = JSON.parse(await ok('profile', 'show', '--json')) as {
      experiences: { achievements: unknown[] }[];
    };
    expect(json.experiences[0]?.achievements).toHaveLength(1);

    const edit = await ok(
      'profile',
      'text',
      'headline',
      '--locale',
      'en',
      '--text',
      'Senior backend developer',
    );
    expect(edit).toMatch(/Persian version is now out of date/);
    expect(await ok('text', 'list', '--stale')).toMatch(/headline \[fa\] \(outdated vs en\)/);

    await ok('experience', 'update', expId, '--not-current', '--end', '2024-06');
    expect(await ok('experience', 'list')).toMatch(/2021-03 – 2024-06/);
    await ok('experience', 'remove', expId);
    expect(await ok('achievement', 'list')).toMatch(/No achievements/);
  });

  it('validates input with clear errors and exit codes', async () => {
    await ok('setup', '--non-interactive', '--name', 'Sara');
    const bad = await cli.run(
      'experience',
      'add',
      '--employer',
      'A',
      '--title',
      'B',
      '--start',
      '2021-13',
    );
    expect(bad.code).toBe(2);
    expect(bad.err).toMatch(/YYYY, YYYY-MM or YYYY-MM-DD/);
    const country = await cli.run('eligibility', 'set', '--work-from', 'XX');
    expect(country.code).toBe(2);
    const missing = await cli.run('experience', 'remove', 'deadbeef');
    expect(missing.code).toBe(3);
    const unknown = await cli.run('eligibility', 'set', '--passport', 'X1');
    expect(unknown.code).toBe(2);
  });

  it('stores preferences and minimal eligibility', async () => {
    await ok('setup', '--non-interactive', '--name', 'Sara');
    await ok(
      'preferences',
      'set',
      '--roles',
      'Backend Developer,Software Engineer',
      '--seniority',
      'mid,senior',
      '--employment',
      'full_time,contract',
      '--markets',
      'iran,international',
      '--countries',
      'de,nl',
      '--arrangements',
      'remote,hybrid',
      '--salary',
      '60000:EUR:year',
      '--timezone',
      'Asia/Tehran',
      '--resume-locales',
      'en,fa',
    );
    const prefs = JSON.parse(await ok('preferences', 'show', '--json')) as Record<string, unknown>;
    expect(prefs).toMatchObject({
      targetCountries: ['DE', 'NL'],
      salaryFloor: { amount: 60000, currency: 'EUR', period: 'year' },
      resumeLocales: ['en', 'fa'],
    });
    await ok('preferences', 'set', '--no-salary');
    expect(JSON.parse(await ok('preferences', 'show', '--json'))).toMatchObject({
      salaryFloor: null,
    });

    await ok(
      'eligibility',
      'set',
      '--work-from',
      'IR',
      '--right-to-work',
      'IR',
      '--needs-sponsorship',
      'yes',
      '--relocate',
      'yes',
      '--relocation-countries',
      'DE,NL',
    );
    const shown = await ok('eligibility', 'show');
    expect(shown).toMatch(/Needs sponsorship:\s+yes/);
    expect(shown).toMatch(/not sent to your AI host/);
  });

  it('registers project folders without scanning them', async () => {
    await ok('setup', '--non-interactive', '--name', 'Sara');
    const project = join(cli.root, 'my api');
    mkdirSync(project);
    expect(await ok('projects', 'add', project, '--description', 'Order service')).toMatch(
      /Nothing was read/,
    );
    const dup = await cli.run('projects', 'add', project, '--name', 'again');
    expect(dup.code).toBe(4);
    const unsafe = await cli.run('projects', 'add', cli.home);
    expect(unsafe.code).toBe(7);
    expect(await ok('projects', 'list')).toMatch(/my api/);
    expect(await ok('projects', 'remove', 'my api')).toMatch(/not touched/);
    expect(existsSync(project)).toBe(true);
  });

  it('backs up, exports, restores and deletes with confirmation', async () => {
    await ok('setup', '--non-interactive', '--name', 'Sara');
    expect(await ok('backup')).toMatch(/Backup written/);
    expect(await ok('backup', '--list')).toMatch(/careerpilot-.*-manual\.db/);
    const exportFile = join(cli.root, 'out', 'export.zip');
    expect(await ok('export', '--output', exportFile)).toMatch(/Export written/);
    await ok('profile', 'set', '--name', 'Changed');

    const noConfirm = await cli.run('restore', exportFile);
    expect(noConfirm.code).toBe(8);
    const wrong = await cli.run('restore', exportFile, '--confirm', 'yes');
    expect(wrong.code).toBe(2);
    expect(await ok('restore', exportFile, '--confirm', 'replace my careerpilot data')).toMatch(
      /previous data was saved/,
    );
    expect(await ok('profile', 'show')).toMatch(/^Sara/);

    cli.interactive = true;
    cli.answers = ['nope'];
    const declined = await cli.run('delete');
    expect(declined.code).toBe(2);
    expect(existsSync(join(cli.home, 'careerpilot.db'))).toBe(true);
    cli.answers = ['delete my careerpilot data'];
    const deleted = await cli.run('delete');
    expect(deleted.code).toBe(0);
    expect(deleted.out).toMatch(/Registered project folders are not touched/);
    expect(existsSync(cli.home)).toBe(false);
  });

  it('prints MCP setup help and agent rules', async () => {
    await ok('setup', '--non-interactive');
    expect(await ok('mcp', 'config')).toMatch(/"mcpServers"/);
    expect(await ok('mcp', 'install', 'claude', '--dry-run')).toMatch(
      /^claude mcp add --env ["']?CAREERPILOT_HOME=.* --transport stdio --scope user careerpilot -- /,
    );
    expect(await ok('mcp', 'install', 'codex', '--dry-run')).toMatch(
      /^codex mcp add careerpilot --env ["']?CAREERPILOT_HOME=.* -- /,
    );
    const config = await ok('mcp', 'config');
    expect(config).toMatch(/codex mcp add careerpilot/);
    expect(config).toMatch(/\[mcp_servers\.careerpilot\]/);
    expect(await ok('mcp', 'config', '--toml')).toMatch(
      /^\[mcp_servers\.careerpilot\]\ncommand = "/,
    );
    expect((await cli.run('mcp', 'install', 'cursor')).code).toBe(2);
    expect(await ok('mcp', 'instructions')).toMatch(/Never run `careerpilot review`/);
    expect(await ok('mcp', 'instructions', '--codex-rules')).toMatch(
      /prefix_rule\([\s\S]*decision = "forbidden"/,
    );
  });
});
