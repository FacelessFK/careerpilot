import type { Command } from 'commander';
import {
  CareerPilotError,
  isSupportedNodeVersion,
  MIN_NODE_VERSION,
  normalizeCountryCode,
} from '@careerpilot/core';
import {
  driverFromEnv,
  findOnPath,
  installClaudeCode,
  installCodex,
  mcpLaunch,
  runDoctor,
  type DoctorCheck,
} from '@careerpilot/infra';
import { APP_ROOT, ENTRY_SCRIPT } from '../app-paths.js';
import { dataDirFor, openFor } from '../context.js';
import { json } from '../format.js';
import type { CliIo } from '../io.js';
import { claudeInstructions, codexInstructions } from './mcp.js';

const ICON: Record<DoctorCheck['status'], string> = {
  ok: 'OK  ',
  warn: 'WARN',
  fail: 'FAIL',
  info: 'INFO',
};

export function printChecks(io: CliIo, checks: DoctorCheck[]): void {
  for (const c of checks) {
    io.out(`[${ICON[c.status]}] ${c.title}: ${c.detail}`);
    if (c.fix && c.status !== 'ok') io.out(`       → ${c.fix}`);
  }
}

export const PRIVACY_NOTICE = [
  'Privacy:',
  '  • Your data stays on this computer in the data directory above. No account, cloud database or telemetry.',
  '  • CareerPilot does not encrypt the database itself. Turn on OS disk encryption:',
  '    BitLocker (Windows), FileVault (macOS) or LUKS (Linux).',
  '  • When you ask Claude Code, Codex or another AI host to read your profile, that host may send the',
  '    content to its provider under its own terms. Work-eligibility details are not shared with it.',
  '  • Project scans stay on this computer. AI hosts see a project only after you choose a sharing',
  '    level for it with "careerpilot projects share".',
  '  • Back up with "careerpilot export"; delete everything with "careerpilot delete".',
].join('\n');

function interactive(io: CliIo, opts: { nonInteractive?: boolean }): boolean {
  return io.interactive && !opts.nonInteractive && !io.env['CI'];
}

export function registerSetupCommands(program: Command, io: CliIo): void {
  program
    .command('setup')
    .description('Create your local data directory and database, then connect an AI host')
    .option(
      '--non-interactive',
      'never ask questions (also implied when not in a terminal or in CI)',
    )
    .option('--name <name>', 'your full name (creates the profile)')
    .option('--email <email>', 'your email')
    .option('--country <code>', 'ISO country code you live in, e.g. IR')
    .option('--locale <locale>', 'default profile language: en or fa')
    .option('--install-claude', 'register the MCP server with Claude Code')
    .action(
      async (o: {
        nonInteractive?: boolean;
        name?: string;
        email?: string;
        country?: string;
        locale?: string;
        installClaude?: boolean;
      }) => {
        if (!isSupportedNodeVersion(process.version)) {
          throw new CareerPilotError(
            'ENVIRONMENT',
            `Node.js ${MIN_NODE_VERSION} or later is required (found ${process.version}).`,
          );
        }
        const ask = interactive(io, o);
        const dataDir = dataDirFor(io);
        io.out(`CareerPilot setup\n\nData directory: ${dataDir}`);
        const ctx = openFor(io, true);
        try {
          io.out(`Database ready (${ctx.db.name}).`);
          let name = o.name;
          let email = o.email;
          let country = o.country;
          let locale = o.locale;
          if (!ctx.service.getProfile() && ask && !name) {
            io.out("\nLet's start your profile. Press Enter to skip any question.");
            name = (await io.ask('Full name: ')) || undefined;
            if (name) {
              email = (await io.ask('Email: ')) || undefined;
              country = (await io.ask('Country you live in (ISO code, e.g. IR): ')) || undefined;
              locale = (await io.ask('Default profile language, en or fa [en]: ')) || undefined;
            }
          }
          if (name || ctx.service.getProfile()) {
            if (name || email || country || locale) {
              const p = ctx.service.updateProfile({
                ...(name ? { fullName: name } : {}),
                ...(email ? { email } : {}),
                ...(country ? { countryCode: normalizeCountryCode(country) ?? country } : {}),
                ...(locale ? { defaultLocale: locale } : {}),
              });
              io.out(`Profile saved for ${p.fullName}.`);
            }
          } else {
            io.out(
              'No profile yet. Create it later with: careerpilot profile set --name "Your Name"',
            );
          }
        } finally {
          ctx.close();
        }

        io.out('\n' + PRIVACY_NOTICE + '\n');

        const claude = findOnPath('claude', io.env);
        let install = o.installClaude ?? false;
        if (!install && claude && ask) {
          install = /^y(es)?$/i.test(
            await io.ask('Register CareerPilot with Claude Code now? [y/N] '),
          );
        }
        if (install) {
          try {
            await installClaudeCode(mcpLaunch(ENTRY_SCRIPT, dataDir), 'user');
            io.out('Registered with Claude Code. Check with: claude mcp get careerpilot');
          } catch (error) {
            io.err(`Could not register automatically: ${(error as Error).message}`);
            io.out(claudeInstructions(io));
          }
        } else {
          io.out(claudeInstructions(io));
        }
        io.out('');
        const codex = findOnPath('codex', io.env);
        if (
          codex &&
          ask &&
          /^y(es)?$/i.test(await io.ask('Register CareerPilot with OpenAI Codex now? [y/N] '))
        ) {
          try {
            await installCodex(mcpLaunch(ENTRY_SCRIPT, dataDir));
            io.out('Registered with OpenAI Codex. Check with: codex mcp get careerpilot');
          } catch (error) {
            io.err(`Could not register automatically: ${(error as Error).message}`);
            io.out(codexInstructions(io));
          }
        } else {
          io.out(codexInstructions(io));
        }
        io.out(
          '\nRecommended: add the agent rules from "careerpilot mcp instructions" to your CLAUDE.md or AGENTS.md.\n',
        );

        const checks = runDoctor({
          dataDir,
          appRoot: APP_ROOT,
          entryScript: ENTRY_SCRIPT,
          driver: driverFromEnv(io.env),
          env: io.env,
        });
        printChecks(io, checks);
        if (checks.some((c) => c.status === 'fail')) {
          throw new CareerPilotError(
            'ENVIRONMENT',
            'Setup finished with problems; see the FAIL lines above.',
          );
        }
        io.out('\nSetup complete. Try: careerpilot profile show');
      },
    );

  program
    .command('doctor')
    .description('Check your installation and data (read-only)')
    .option('--json', 'machine-readable output')
    .action((o: { json?: boolean }) => {
      const checks = runDoctor({
        dataDir: dataDirFor(io),
        appRoot: APP_ROOT,
        entryScript: ENTRY_SCRIPT,
        env: io.env,
        driver: driverFromEnv(io.env),
      });
      if (o.json) io.out(json({ ok: !checks.some((c) => c.status === 'fail'), checks }));
      else printChecks(io, checks);
      if (checks.some((c) => c.status === 'fail')) {
        throw new CareerPilotError(
          'ENVIRONMENT',
          'careerpilot doctor found problems (see FAIL lines).',
        );
      }
    });
}
