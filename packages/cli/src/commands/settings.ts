import type { Command } from 'commander';
import { CareerPilotError, countryName } from '@careerpilot/core';
import { withContext } from '../context.js';
import { json } from '../format.js';
import type { CliIo } from '../io.js';
import { csv, defined, numberOption, triState } from './shared.js';

function parseSalary(value: string): { amount: number; currency: string; period: string } {
  const [amount, currency, period] = value.split(':');
  if (!amount || !currency || !period) {
    throw new CareerPilotError(
      'VALIDATION',
      'Salary looks like AMOUNT:CURRENCY:PERIOD, e.g. 60000:EUR:year',
    );
  }
  return { amount: numberOption(amount, 'salary amount'), currency, period };
}

const yn = (v: boolean | null) => (v === null ? 'not answered' : v ? 'yes' : 'no');
const countries = (codes: string[]) =>
  codes.length ? codes.map((c) => `${c} (${countryName(c, 'en')})`).join(', ') : '—';

export function registerSettingsCommands(program: Command, io: CliIo): void {
  const prefs = program.command('preferences').description('Job search preferences');
  prefs
    .command('show')
    .option('--json', 'machine-readable output')
    .action(async (o: { json?: boolean }) =>
      withContext(io, ({ service }) => {
        const p = service.getPreferences();
        if (o.json) return io.out(json(p));
        io.out(
          [
            `Target roles:      ${p.targetRoles.join(', ') || '—'}`,
            `Seniority:         ${p.seniority.join(', ') || '—'}`,
            `Employment types:  ${p.employmentTypes.join(', ') || '—'}`,
            `Markets:           ${p.markets.join(', ') || '—'}`,
            `Target countries:  ${countries(p.targetCountries)}`,
            `Work arrangements: ${p.workArrangements.join(', ') || '—'}`,
            `Salary floor:      ${p.salaryFloor ? `${p.salaryFloor.amount} ${p.salaryFloor.currency} per ${p.salaryFloor.period}` : '—'}`,
            `Timezone:          ${p.timezone ?? '—'}`,
            `Resume languages:  ${p.resumeLocales.join(', ')}`,
          ].join('\n'),
        );
      }),
    );
  prefs
    .command('set')
    .description('Update preferences; list options take comma-separated values')
    .option('--roles <list>', 'target roles, e.g. "Backend Developer,Software Engineer"')
    .option('--seniority <list>', 'intern, junior, mid, senior, staff, principal, lead, manager')
    .option('--employment <list>', 'full_time, contract')
    .option('--markets <list>', 'iran, international')
    .option('--countries <list>', 'ISO country codes, e.g. DE,NL,CA')
    .option('--arrangements <list>', 'remote, hybrid, onsite')
    .option('--salary <amount:currency:period>', 'minimum salary, e.g. 60000:EUR:year')
    .option('--no-salary', 'remove the salary floor')
    .option('--timezone <zone>', 'IANA time zone, e.g. Asia/Tehran')
    .option('--resume-locales <list>', 'en, fa')
    .action(async (o: Record<string, string | boolean | undefined>) =>
      withContext(io, ({ service }) => {
        const list = (k: string) => (typeof o[k] === 'string' ? csv(o[k]) : undefined);
        service.updatePreferences(
          defined({
            targetRoles: list('roles'),
            seniority: list('seniority'),
            employmentTypes: list('employment'),
            markets: list('markets'),
            targetCountries: list('countries'),
            workArrangements: list('arrangements'),
            salaryFloor:
              o['salary'] === false
                ? null
                : typeof o['salary'] === 'string'
                  ? parseSalary(o['salary'])
                  : undefined,
            timezone: o['timezone'],
            resumeLocales: list('resumeLocales'),
          }),
        );
        io.out('Preferences saved.');
      }),
    );

  const elig = program
    .command('eligibility')
    .description(
      'Minimal work eligibility. CareerPilot never stores passport, national ID, visa or permit numbers.',
    );
  elig
    .command('show')
    .option('--json', 'machine-readable output')
    .action(async (o: { json?: boolean }) =>
      withContext(io, ({ service }) => {
        const e = service.getEligibility();
        if (o.json) return io.out(json(e));
        io.out(
          [
            `Works from:            ${e.workFromCountry ? countries([e.workFromCountry]) : '—'}`,
            `Right to work in:      ${countries(e.rightToWorkCountries)}`,
            `Needs sponsorship:     ${yn(e.needsSponsorship)}`,
            `Willing to relocate:   ${yn(e.relocationWilling)}`,
            `Relocation countries:  ${countries(e.relocationCountries)}`,
            '',
            'These details stay on this computer and are not sent to your AI host.',
          ].join('\n'),
        );
      }),
    );
  elig
    .command('set')
    .option('--work-from <code>', 'country you will work from ("" to clear)')
    .option('--right-to-work <list>', 'countries where you already have the right to work')
    .option('--needs-sponsorship <answer>', 'yes, no or unknown')
    .option('--relocate <answer>', 'yes, no or unknown')
    .option('--relocation-countries <list>', 'countries you would relocate to')
    .action(async (o: Record<string, string | undefined>) =>
      withContext(io, ({ service }) => {
        service.updateEligibility(
          defined({
            workFromCountry: o['workFrom'] === '' ? null : o['workFrom'],
            rightToWorkCountries:
              o['rightToWork'] === undefined ? undefined : csv(o['rightToWork']),
            needsSponsorship:
              o['needsSponsorship'] === undefined ? undefined : triState(o['needsSponsorship']),
            relocationWilling: o['relocate'] === undefined ? undefined : triState(o['relocate']),
            relocationCountries:
              o['relocationCountries'] === undefined ? undefined : csv(o['relocationCountries']),
          }),
        );
        io.out('Work eligibility saved. It stays on this computer.');
      }),
    );
}
