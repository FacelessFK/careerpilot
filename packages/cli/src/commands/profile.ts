import type { Command } from 'commander';
import {
  CareerPilotError,
  LOCALIZED_FIELDS,
  type LocalizedEntityType,
  type ProfileService,
} from '@careerpilot/core';
import { resolveId, withContext } from '../context.js';
import { json, renderProfile, shortId } from '../format.js';
import type { CliIo } from '../io.js';
import { defined, localeOption, numberOption } from './shared.js';

function parseLinks(values: string[] | undefined): { label: string; url: string }[] | undefined {
  if (!values) return undefined;
  return values.map((v) => {
    const i = v.indexOf('=');
    if (i <= 0)
      throw new CareerPilotError(
        'VALIDATION',
        `Links look like label=https://example.com (got "${v}")`,
      );
    return { label: v.slice(0, i), url: v.slice(i + 1) };
  });
}

export function registerProfileCommands(program: Command, io: CliIo): void {
  const profile = program.command('profile').description('View and edit your candidate profile');

  profile
    .command('show')
    .description('Show your profile')
    .option('--locale <locale>', 'language for descriptive text: en or fa')
    .option('--json', 'machine-readable output')
    .action(async (opts: { locale?: string; json?: boolean }) =>
      withContext(io, ({ service }) => {
        const view = service.view(opts.locale ? localeOption(opts.locale) : undefined);
        io.out(opts.json ? json(view) : renderProfile(view));
      }),
    );

  profile
    .command('set')
    .description('Create or update contact details (language-neutral facts)')
    .option('--name <name>', 'full name')
    .option('--email <email>', 'email address ("" to clear)')
    .option('--phone <phone>', 'phone number ("" to clear)')
    .option('--city <city>', 'city ("" to clear)')
    .option('--country <code>', 'ISO country code, e.g. IR, DE ("" to clear)')
    .option('--locale <locale>', 'default language for your profile: en or fa')
    .option('--link <label=url...>', 'profile link, repeatable (replaces existing links)')
    .option('--clear-links', 'remove all links')
    .action(async (opts: Record<string, string | string[] | boolean | undefined>) =>
      withContext(io, ({ service }) => {
        const clear = (v: unknown) => (v === '' ? null : v);
        const links = opts['clearLinks'] ? [] : parseLinks(opts['link'] as string[] | undefined);
        const p = service.updateProfile(
          defined({
            fullName: opts['name'],
            email: clear(opts['email']),
            phone: clear(opts['phone']),
            city: clear(opts['city']),
            countryCode: clear(opts['country']),
            defaultLocale: opts['locale'],
            links,
          }),
        );
        io.out(`Profile saved (version ${p.version}).`);
      }),
    );

  profile
    .command('text <field>')
    .description(`Set your profile ${LOCALIZED_FIELDS.profile.join(' or ')} in one language`)
    .requiredOption('--locale <locale>', 'en or fa')
    .option('--text <text>', 'the text')
    .option(
      '--translation-of <locale>',
      'this text is a translation of the current text in that language',
    )
    .option('--clear', 'remove the text in this language')
    .action(
      async (
        field: string,
        opts: { locale: string; text?: string; clear?: boolean; translationOf?: string },
      ) =>
        withContext(io, ({ service }) => {
          const locale = localeOption(opts.locale);
          if (opts.clear) {
            service.removeText('profile', 'profile', field, locale);
            io.out(`Removed ${field} (${locale}).`);
            return;
          }
          if (opts.text === undefined)
            throw new CareerPilotError('VALIDATION', 'Pass --text "..." or --clear');
          const t = service.setText({
            entityType: 'profile',
            entityId: 'profile',
            field,
            locale,
            text: opts.text,
            ...(opts.translationOf ? { translationOf: [localeOption(opts.translationOf)] } : {}),
          });
          io.out(
            `Saved ${field} (${locale}).${otherLocaleHint(service, 'profile', 'profile', field, t.locale)}`,
          );
        }),
    );

  // ---- experience ------------------------------------------------------------------------------
  const exp = program.command('experience').description('Work experience');
  const experienceOptions = (cmd: Command, required: boolean) => {
    const defs: [string, string][] = [
      ['--employer <name>', 'employer name'],
      ['--title <title>', 'job title'],
      ['--start <date>', 'start date: YYYY, YYYY-MM or YYYY-MM-DD'],
    ];
    for (const [flags, description] of defs) {
      if (required) cmd.requiredOption(flags, description);
      else cmd.option(flags, description);
    }
    return cmd
      .option('--end <date>', 'end date ("" to clear)')
      .option('--current', 'you still work here')
      .option('--not-current', 'you no longer work here')
      .option('--type <type>', 'full_time, contract, part_time, internship or freelance')
      .option('--city <city>', 'city')
      .option('--country <code>', 'ISO country code')
      .option('--arrangement <arrangement>', 'onsite, hybrid or remote');
  };
  const experienceInput = (o: Record<string, string | boolean | undefined>) =>
    defined({
      employerName: o['employer'],
      title: o['title'],
      startDate: o['start'],
      endDate: o['end'] === '' ? null : o['end'],
      current: o['current'] ? true : o['notCurrent'] ? false : undefined,
      employmentType: o['type'],
      city: o['city'],
      countryCode: o['country'],
      arrangement: o['arrangement'],
    });

  experienceOptions(exp.command('add').description('Add a position'), true)
    .option('--description <text>', 'what you did, in --locale')
    .option('--locale <locale>', 'language of --description (default: profile default)')
    .action(async (o: Record<string, string | boolean | undefined>) =>
      withContext(io, ({ service, db }) =>
        db.transaction(() => {
          const e = service.addExperience(experienceInput(o));
          if (typeof o['description'] === 'string') {
            const locale = localeOption(
              o['locale'] as string | undefined,
              service.getProfile()?.defaultLocale,
            );
            service.setText({
              entityType: 'experience',
              entityId: e.id,
              field: 'description',
              locale,
              text: o['description'],
            });
          }
          io.out(`Added experience ${shortId(e.id)}: ${e.title} at ${e.employerName}.`);
        }),
      ),
    );

  experienceOptions(exp.command('update <id>').description('Change a position'), false).action(
    async (id: string, o: Record<string, string | boolean | undefined>) =>
      withContext(io, ({ service }) => {
        const item = resolveId(service.listExperiences(), id, 'experience');
        const e = service.updateExperience(item.id, experienceInput(o));
        io.out(`Updated experience ${shortId(e.id)}.`);
      }),
  );

  exp
    .command('list')
    .option('--json', 'machine-readable output')
    .action(async (o: { json?: boolean }) =>
      withContext(io, ({ service }) => {
        const list = service.listExperiences();
        if (o.json) return io.out(json(list));
        if (!list.length)
          return io.out('No experience yet. Add one with: careerpilot experience add --help');
        for (const e of list) {
          io.out(
            `${shortId(e.id)}  ${e.startDate} – ${e.current ? 'present' : (e.endDate ?? '?')}  ${e.title} @ ${e.employerName} (${e.employmentType})`,
          );
        }
      }),
    );

  exp
    .command('remove <id>')
    .description('Delete a position and its achievements and texts')
    .action(async (id: string) =>
      withContext(io, ({ service }) => {
        const item = resolveId(service.listExperiences(), id, 'experience');
        service.removeExperience(item.id);
        io.out(`Removed experience ${shortId(item.id)}.`);
      }),
    );

  // ---- education -------------------------------------------------------------------------------
  const edu = program.command('education').description('Education');
  edu
    .command('add')
    .requiredOption('--institution <name>', 'school or university')
    .option('--degree <degree>', 'degree, e.g. BSc')
    .option('--field <field>', 'field of study')
    .option('--start <date>', 'start date')
    .option('--end <date>', 'end date')
    .option('--description <text>', 'optional description in --locale')
    .option('--locale <locale>', 'language of --description')
    .action(async (o: Record<string, string | undefined>) =>
      withContext(io, ({ service, db }) =>
        db.transaction(() => {
          const e = service.addEducation(
            defined({
              institution: o['institution'],
              degree: o['degree'],
              fieldOfStudy: o['field'],
              startDate: o['start'],
              endDate: o['end'],
            }),
          );
          if (o['description']) {
            const locale = localeOption(o['locale'], service.getProfile()?.defaultLocale);
            service.setText({
              entityType: 'education',
              entityId: e.id,
              field: 'description',
              locale,
              text: o['description'],
            });
          }
          io.out(`Added education ${shortId(e.id)}: ${e.institution}.`);
        }),
      ),
    );
  edu
    .command('list')
    .option('--json', 'machine-readable output')
    .action(async (o: { json?: boolean }) =>
      withContext(io, ({ service }) => {
        const list = service.listEducation();
        if (o.json) return io.out(json(list));
        if (!list.length) return io.out('No education yet.');
        for (const e of list)
          io.out(
            `${shortId(e.id)}  ${e.institution}  ${[e.degree, e.fieldOfStudy].filter(Boolean).join(', ')}`,
          );
      }),
    );
  edu.command('remove <id>').action(async (id: string) =>
    withContext(io, ({ service }) => {
      const item = resolveId(service.listEducation(), id, 'education');
      service.removeEducation(item.id);
      io.out(`Removed education ${shortId(item.id)}.`);
    }),
  );

  // ---- languages -------------------------------------------------------------------------------
  const lang = program.command('language').description('Spoken languages');
  lang
    .command('set <code> <proficiency>')
    .description('Add or update a language, e.g. "language set fa native" or "language set en c1"')
    .action(async (code: string, proficiency: string) =>
      withContext(io, ({ service }) => {
        const l = service.setLanguage({
          languageCode: code,
          proficiency: proficiency.toLowerCase(),
        });
        io.out(`Saved language ${l.languageCode} (${l.proficiency}).`);
      }),
    );
  lang
    .command('list')
    .option('--json', 'machine-readable output')
    .action(async (o: { json?: boolean }) =>
      withContext(io, ({ service }) => {
        const list = service.listLanguages();
        if (o.json) return io.out(json(list));
        if (!list.length) return io.out('No languages yet.');
        for (const l of list) io.out(`${l.languageCode}  ${l.proficiency}`);
      }),
    );
  lang.command('remove <code>').action(async (code: string) =>
    withContext(io, ({ service }) => {
      service.removeLanguage(code);
      io.out(`Removed language ${code}.`);
    }),
  );

  // ---- skills ----------------------------------------------------------------------------------
  const skill = program
    .command('skill')
    .description('Self-declared skills (evidence comes in v0.2)');
  skill
    .command('add <name>')
    .description(
      'Add or update a skill; known names map to canonical skills, e.g. "postgres" or "پایتون"',
    )
    .option('--level <level>', 'beginner, intermediate, advanced or expert')
    .option('--years <years>', 'years of experience')
    .action(async (name: string, o: { level?: string; years?: string }) =>
      withContext(io, ({ service }) => {
        const s = service.setSkill(
          defined({
            name,
            level: o.level,
            years: o.years === undefined ? undefined : numberOption(o.years, '--years'),
          }),
        );
        io.out(
          `Saved skill ${s.nameEn}${s.nameFa && s.nameFa !== s.nameEn ? ` / ${s.nameFa}` : ''} (${s.skillId}).`,
        );
      }),
    );
  skill
    .command('list')
    .option('--json', 'machine-readable output')
    .action(async (o: { json?: boolean }) =>
      withContext(io, ({ service }) => {
        const list = service.listSkills();
        if (o.json) return io.out(json(list));
        if (!list.length) return io.out('No skills yet.');
        for (const s of list)
          io.out(
            `${s.skillId.padEnd(24)} ${s.nameEn}${s.level ? ` (${s.level})` : ''}${s.years !== null ? `, ${s.years}y` : ''}`,
          );
      }),
    );
  skill.command('remove <name>').action(async (name: string) =>
    withContext(io, ({ service }) => {
      service.removeSkill(name);
      io.out(`Removed skill ${name}.`);
    }),
  );

  // ---- achievements ----------------------------------------------------------------------------
  const ach = program
    .command('achievement')
    .description('Achievements, optionally tied to a position');
  ach
    .command('add')
    .requiredOption('--text <text>', 'what you achieved')
    .option('--locale <locale>', 'language of --text')
    .option('--experience <id>', 'position id this belongs to')
    .option('--metric <value>', 'a number, e.g. 40')
    .option('--unit <unit>', 'unit of --metric, e.g. %, ms, users')
    .option('--date <date>', 'when: YYYY, YYYY-MM or YYYY-MM-DD')
    .action(async (o: Record<string, string | undefined>) =>
      withContext(io, ({ service }) => {
        const experienceId = o['experience']
          ? resolveId(service.listExperiences(), o['experience'], 'experience').id
          : undefined;
        const locale = localeOption(o['locale'], service.getProfile()?.defaultLocale);
        const a = service.addAchievement(
          defined({
            experienceId,
            metricValue:
              o['metric'] === undefined ? undefined : numberOption(o['metric'], '--metric'),
            metricUnit: o['unit'],
            date: o['date'],
          }),
          { locale, text: o['text'] ?? '' },
        );
        io.out(`Added achievement ${shortId(a.id)}.`);
      }),
    );
  ach
    .command('list')
    .option('--json', 'machine-readable output')
    .action(async (o: { json?: boolean }) =>
      withContext(io, ({ service }) => {
        const list = service.listAchievements();
        const texts = service.listTexts({ entityType: 'achievement' });
        if (o.json)
          return io.out(
            json(list.map((a) => ({ ...a, texts: texts.filter((t) => t.entityId === a.id) }))),
          );
        if (!list.length) return io.out('No achievements yet.');
        for (const a of list) {
          const t = texts
            .filter((x) => x.entityId === a.id)
            .map((x) => `[${x.locale}] ${x.text}`)
            .join(' | ');
          io.out(`${shortId(a.id)}  ${t}`);
        }
      }),
    );
  ach.command('remove <id>').action(async (id: string) =>
    withContext(io, ({ service }) => {
      const item = resolveId(service.listAchievements(), id, 'achievement');
      service.removeAchievement(item.id);
      io.out(`Removed achievement ${shortId(item.id)}.`);
    }),
  );

  // ---- localized text (generic) ----------------------------------------------------------------
  const text = program.command('text').description('English and Persian text for any profile item');
  text
    .command('set <entity> <id> <field>')
    .description(
      `Set text. Entities and fields: ${Object.entries(LOCALIZED_FIELDS)
        .map(([k, v]) => `${k}(${v.join('/')})`)
        .join(', ')}`,
    )
    .requiredOption('--locale <locale>', 'en or fa')
    .requiredOption('--text <text>', 'the text')
    .option(
      '--translation-of <locale>',
      'this text is a translation of the current text in that language',
    )
    .action(
      async (
        entity: string,
        id: string,
        field: string,
        o: { locale: string; text: string; translationOf?: string },
      ) =>
        withContext(io, ({ service }) => {
          const entityId = resolveEntityId(service, entity, id);
          const t = service.setText({
            entityType: entity,
            entityId,
            field,
            locale: localeOption(o.locale),
            text: o.text,
            ...(o.translationOf ? { translationOf: [localeOption(o.translationOf)] } : {}),
          });
          io.out(
            `Saved ${entity} ${field} (${t.locale}).${otherLocaleHint(service, t.entityType, entityId, field, t.locale)}`,
          );
        }),
    );
  text
    .command('list')
    .option('--stale', 'only texts whose translation is out of date')
    .option('--json', 'machine-readable output')
    .action(async (o: { stale?: boolean; json?: boolean }) =>
      withContext(io, ({ service }) => {
        const list = service.listTexts().filter((t) => !o.stale || t.stale);
        if (o.json) return io.out(json(list));
        if (!list.length)
          return io.out(o.stale ? 'All translations are up to date.' : 'No texts yet.');
        for (const t of list) {
          const flags = [
            t.stale ? `outdated vs ${t.behind.join(',')}` : '',
            t.status === 'draft' ? 'draft' : '',
          ]
            .filter(Boolean)
            .join(', ');
          io.out(
            `${t.entityType}/${shortId(t.entityId)}/${t.field} [${t.locale}]${flags ? ` (${flags})` : ''}: ${t.text}`,
          );
        }
      }),
    );
  text
    .command('remove <entity> <id> <field>')
    .requiredOption('--locale <locale>', 'en or fa')
    .action(async (entity: string, id: string, field: string, o: { locale: string }) =>
      withContext(io, ({ service }) => {
        const entityId = resolveEntityId(service, entity, id);
        service.removeText(entity as LocalizedEntityType, entityId, field, localeOption(o.locale));
        io.out(`Removed ${entity} ${field} (${o.locale}).`);
      }),
    );
}

function otherLocaleHint(
  service: ProfileService,
  entityType: LocalizedEntityType,
  entityId: string,
  field: string,
  locale: string,
): string {
  const others = service
    .listTexts({ entityType, entityId })
    .filter((t) => t.field === field && t.locale !== locale && t.stale);
  if (!others.length) return '';
  const names = others.map((t) => (t.locale === 'fa' ? 'Persian' : 'English')).join(' and ');
  return ` The ${names} version is now out of date; update it too.`;
}

function resolveEntityId(service: ProfileService, entity: string, id: string): string {
  switch (entity) {
    case 'profile':
      return 'profile';
    case 'experience':
      return resolveId(service.listExperiences(), id, 'experience').id;
    case 'education':
      return resolveId(service.listEducation(), id, 'education').id;
    case 'achievement':
      return resolveId(service.listAchievements(), id, 'achievement').id;
    case 'project_folder':
      return resolveId(service.listProjectFolders(), id, 'project folder').id;
    default:
      throw new CareerPilotError(
        'VALIDATION',
        `Unknown entity "${entity}". Use one of: ${Object.keys(LOCALIZED_FIELDS).join(', ')}`,
      );
  }
}
