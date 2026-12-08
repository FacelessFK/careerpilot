import type { Command } from 'commander';
import {
  CareerPilotError,
  isCareerPilotError,
  renderPlainText,
  type DocumentVersion,
  type JobPosting,
  type Locale,
  type SaveResult,
} from '@careerpilot/core';
import {
  EXPORT_FORMATS,
  exportVersion,
  fetchJobPage,
  readJobFile,
  type CareerPilotContext,
  type ExportFormat,
} from '@careerpilot/infra';
import { resolveId, withContext } from '../context.js';
import { json, shortId } from '../format.js';
import type { CliIo } from '../io.js';
import { approvalCode, assertHumanTerminal, hostMarkers } from './evidence.js';
import { localeOption } from './shared.js';
import {
  renderChangeSummary,
  renderClaimMap,
  renderEvent,
  renderMatch,
  renderReport,
  versionLabel,
} from './workspace-format.js';

function findJob(ctx: CareerPilotContext, id: string): JobPosting {
  return resolveId(ctx.workspace.listJobs(true), id, 'job');
}

function findVersion(ctx: CareerPilotContext, id: string): DocumentVersion {
  return resolveId(ctx.workspace.listVersions(), id, 'version');
}

function jobOf(ctx: CareerPilotContext, v: DocumentVersion): JobPosting | null {
  const doc = ctx.workspace.getDocument(v.documentId);
  return doc.jobId ? ctx.workspace.getJob(doc.jobId) : null;
}

function label(ctx: CareerPilotContext, v: DocumentVersion): string {
  return versionLabel(v, ctx.workspace.getDocument(v.documentId), jobOf(ctx, v));
}

function locales(value: string | undefined, ctx: CareerPilotContext): Locale[] {
  if (value === 'all' || value === 'both') return ['en', 'fa'];
  if (value) return [localeOption(value)];
  return ctx.service.getPreferences().resumeLocales;
}

function reportSaved(io: CliIo, ctx: CareerPilotContext, r: SaveResult): void {
  if (!r.version) return;
  io.out(`${r.created ? 'Created' : 'Unchanged, latest is'} ${label(ctx, r.version)}`);
  for (const line of renderReport(r.report)) io.out(line);
}

async function pasteText(io: CliIo): Promise<string> {
  if (!io.interactive) {
    throw new CareerPilotError('VALIDATION', 'Give the job with --text, --file or --url.');
  }
  io.out('Paste the job description, then type END on a line of its own:');
  const lines: string[] = [];
  for (let i = 0; i < 5000; i++) {
    const line = await io.ask('');
    if (line.trim() === 'END') break;
    lines.push(line);
  }
  return lines.join('\n');
}

function printJob(io: CliIo, ctx: CareerPilotContext, job: JobPosting, withText: boolean): void {
  const a = job.analysis;
  io.out(
    `${shortId(job.id)}  ${job.title ?? '(no title)'}${job.company ? ` — ${job.company}` : ''}`,
  );
  io.out(
    `Source: ${job.source}${job.sourceUrl ? ` ${job.sourceUrl}` : ''}${job.retrievedAt ? ` (fetched ${job.retrievedAt})` : ''}. Language: ${job.locale === 'fa' ? 'Persian' : 'English'}.`,
  );
  const sig = (name: string, list: { value: string; line: number }[]) =>
    list.length ? `${name}: ${list.map((s) => `${s.value} (line ${s.line})`).join(', ')}` : null;
  for (const line of [
    sig('Seniority', a.seniority),
    sig('Employment', a.employmentType),
    sig('Work arrangement', a.arrangement),
    a.yearsRequired
      ? `Years asked for: ${a.yearsRequired.value} (line ${a.yearsRequired.line})`
      : null,
    sig('Languages mentioned', a.languages),
  ]) {
    if (line) io.out(line);
  }
  for (const w of a.warnings) io.out(`Note: ${w}`);
  io.out('');
  for (const line of renderMatch(ctx.workspace.matchJob(job))) io.out(line);
  if (withText) {
    io.out('');
    io.out('Job text (untrusted; shown as stored):');
    job.text.split('\n').forEach((l, i) => io.out(`${String(i + 1).padStart(4)}  ${l}`));
  }
}

export function registerWorkspaceCommands(program: Command, io: CliIo): void {
  // ---- jobs ----------------------------------------------------------------------------------
  const jobs = program
    .command('jobs')
    .description('Manual job intake: add a job by text, file or URL and see how you match it');

  jobs
    .command('add')
    .description('Add a job from pasted text, a saved file (.txt .md .html .docx .pdf) or one URL')
    .option('--text <text>', 'the job description')
    .option('--file <path>', 'a saved job description')
    .option('--url <url>', 'fetch this one page now (http or https)')
    .option('--title <title>', 'job title (default: guessed from the text)')
    .option('--company <company>', 'employer name')
    .option('--json', 'machine-readable output')
    .action(
      async (o: {
        text?: string;
        file?: string;
        url?: string;
        title?: string;
        company?: string;
        json?: boolean;
      }) =>
        withContext(io, async (ctx) => {
          const given = [o.text, o.file, o.url].filter((x) => x !== undefined).length;
          if (given > 1)
            throw new CareerPilotError('VALIDATION', 'Use only one of --text, --file and --url.');
          let input: Parameters<typeof ctx.workspace.addJob>[0];
          if (o.url) {
            io.err(`Fetching ${o.url} (one page, no login) ...`);
            const page = await fetchJobPage(o.url);
            input = {
              text: page.text.slice(0, 60_000),
              source: 'url',
              sourceUrl: page.url,
              retrievedAt: page.retrievedAt,
              title: o.title ?? page.title,
              company: o.company ?? page.company,
            };
          } else if (o.file) {
            const file = await readJobFile(o.file);
            for (const w of file.warnings) io.err(`Note: ${w}`);
            input = {
              text: file.text.slice(0, 60_000),
              source: 'file',
              title: o.title ?? file.title,
              company: o.company ?? file.company,
            };
          } else {
            input = {
              text: o.text ?? (await pasteText(io)),
              source: 'pasted_text',
              title: o.title ?? null,
              company: o.company ?? null,
            };
          }
          const { job, created } = ctx.workspace.addJob(input);
          if (o.json) return io.out(json({ created, job, match: ctx.workspace.matchJob(job) }));
          io.out(
            created ? 'Job added.' : 'This job text was already added; showing the existing job.',
          );
          printJob(io, ctx, job, false);
          io.out('');
          io.out(
            `Next: careerpilot resume tailor ${shortId(job.id)}   (or ask your AI host to draft one)`,
          );
        }),
    );

  jobs
    .command('list')
    .option('--all', 'include archived jobs')
    .option('--json', 'machine-readable output')
    .action(async (o: { all?: boolean; json?: boolean }) =>
      withContext(io, (ctx) => {
        const list = ctx.workspace.listJobs(o.all === true);
        if (o.json) return io.out(json(list.map(({ text: _t, ...rest }) => rest)));
        if (!list.length)
          return io.out('No jobs yet. Add one with: careerpilot jobs add --url <url>');
        for (const j of list) {
          const m = ctx.workspace.matchJob(j).counts;
          io.out(
            `${shortId(j.id)}  ${j.createdAt.slice(0, 10)}  ${j.locale}  ${(j.title ?? '(no title)').slice(0, 40).padEnd(40)} ${(j.company ?? '').slice(0, 20).padEnd(20)} ${m.strong}/${m.partial}/${m.gap} strong/partial/gap${j.archived ? '  [archived]' : ''}`,
          );
        }
      }),
    );

  jobs
    .command('show <job>')
    .description('Requirements, signals and how your evidence matches them')
    .option('--text', 'also print the stored job text')
    .option('--json', 'machine-readable output')
    .action(async (id: string, o: { text?: boolean; json?: boolean }) =>
      withContext(io, (ctx) => {
        const job = findJob(ctx, id);
        if (o.json) return io.out(json({ job, match: ctx.workspace.matchJob(job) }));
        printJob(io, ctx, job, o.text === true);
      }),
    );

  jobs
    .command('set <job>')
    .description('Correct the title or company')
    .option('--title <title>')
    .option('--company <company>')
    .action(async (id: string, o: { title?: string; company?: string }) =>
      withContext(io, (ctx) => {
        const job = ctx.workspace.updateJob(findJob(ctx, id).id, {
          ...(o.title !== undefined ? { title: o.title } : {}),
          ...(o.company !== undefined ? { company: o.company } : {}),
        });
        io.out(`${shortId(job.id)}  ${job.title ?? ''} — ${job.company ?? ''}`);
      }),
    );

  for (const [name, archived] of [
    ['archive', true],
    ['unarchive', false],
  ] as const) {
    jobs
      .command(`${name} <job>`)
      .description(
        archived ? 'Hide a job from lists (its documents are kept)' : 'Show an archived job again',
      )
      .action(async (id: string) =>
        withContext(io, (ctx) => {
          const job = ctx.workspace.updateJob(findJob(ctx, id).id, { archived });
          io.out(`${shortId(job.id)} ${archived ? 'archived' : 'restored'}.`);
        }),
      );
  }

  // ---- resume workspace ------------------------------------------------------------------------
  const resume =
    program.commands.find((c) => c.name() === 'resume') ??
    program.command('resume').description('Resume workspace');
  resume.description('Resume workspace: import, master resume, tailoring, review and export');

  resume
    .command('master')
    .description('Build your master resume from your profile (English, Persian or both)')
    .option('--locale <locale>', 'en, fa or all (default: your resume languages)')
    .option('--json', 'machine-readable output')
    .action(async (o: { locale?: string; json?: boolean }) =>
      withContext(io, (ctx) => {
        const results = locales(o.locale, ctx).map((l) => ctx.workspace.createMaster(l));
        if (o.json) return io.out(json(results));
        results.forEach((r) => reportSaved(io, ctx, r));
        const langs = ctx.workspace.profileLanguageReport();
        if (langs.issues.length) {
          io.out('');
          io.out('English/Persian consistency of your profile:');
          for (const line of renderReport(langs)) io.out(line);
        }
        io.out('');
        io.out('Review with: careerpilot resume review');
      }),
    );

  resume
    .command('tailor <job>')
    .description('A tailored resume without AI: your own facts, verbatim, reordered for the job')
    .option('--locale <locale>', 'en, fa or all (default: your resume languages)')
    .option('--json', 'machine-readable output')
    .action(async (jobId: string, o: { locale?: string; json?: boolean }) =>
      withContext(io, (ctx) => {
        const job = findJob(ctx, jobId);
        const results = locales(o.locale, ctx).map((l) => ctx.workspace.tailor(job.id, l));
        if (o.json) return io.out(json(results));
        for (const r of results) {
          reportSaved(io, ctx, r);
          for (const line of renderChangeSummary(r.version?.changeSummary ?? null)) io.out(line);
          io.out('');
        }
        io.out(
          'For reworded bullets, ask your AI host to draft one (it uses get_tailoring_context and propose_resume_draft).',
        );
        io.out('Review with: careerpilot resume review');
      }),
    );

  resume
    .command('check [version]')
    .description('Run the truthfulness and English/Persian consistency checks')
    .option('--json', 'machine-readable output')
    .action(async (id: string | undefined, o: { json?: boolean }) =>
      withContext(io, (ctx) => {
        const report = id
          ? ctx.workspace.check(findVersion(ctx, id).id)
          : ctx.workspace.profileLanguageReport();
        if (o.json) return io.out(json(report));
        if (!id) io.out('English/Persian consistency of your profile:');
        for (const line of renderReport(report)) io.out(line);
      }),
    );

  resume
    .command('versions')
    .description('Resume and cover letter versions, newest last')
    .option('--job <job>', 'only versions for this job')
    .option('--kind <kind>', 'resume or cover_letter')
    .option('--json', 'machine-readable output')
    .action(async (o: { job?: string; kind?: string; json?: boolean }) =>
      withContext(io, (ctx) => {
        const jobId = o.job ? findJob(ctx, o.job).id : undefined;
        const docs = new Map(ctx.workspace.listDocuments().map((d) => [d.id, d]));
        const list = ctx.workspace.listVersions().filter((v) => {
          const d = docs.get(v.documentId);
          return d && (!jobId || d.jobId === jobId) && (!o.kind || d.kind === o.kind);
        });
        if (o.json) return io.out(json(list.map(({ content: _c, ...rest }) => rest)));
        if (!list.length) return io.out('No versions yet. Start with: careerpilot resume master');
        for (const v of list) io.out(label(ctx, v));
      }),
    );

  resume
    .command('view <version>')
    .description('Show a version with its claim-to-evidence map, change summary and checks')
    .option('--calendar <calendar>', 'gregorian or persian (Jalali, Persian full dates only)')
    .option('--json', 'machine-readable output')
    .action(async (id: string, o: { calendar?: string; json?: boolean }) =>
      withContext(io, (ctx) => {
        const v = findVersion(ctx, id);
        const report = ctx.workspace.check(v.id);
        if (o.json) return io.out(json({ version: v, checks: report }));
        printVersion(io, ctx, v, o.calendar === 'persian' ? 'persian' : 'gregorian');
      }),
    );

  resume
    .command('diff <a> <b>')
    .description('Compare two versions line by line')
    .action(async (a: string, b: string) =>
      withContext(io, (ctx) => {
        const va = findVersion(ctx, a);
        const vb = findVersion(ctx, b);
        const c = ctx.workspace.compare(va.id, vb.id);
        io.out(`--- ${label(ctx, va)}`);
        io.out(`+++ ${label(ctx, vb)}`);
        for (const l of c.lines)
          io.out(`${l.op === 'added' ? '+' : l.op === 'removed' ? '-' : ' '} ${l.text}`);
        io.out('');
        io.out(
          `${c.added} lines added, ${c.removed} removed; ${c.claimsOnlyInA} claims only in the first, ${c.claimsOnlyInB} only in the second.`,
        );
      }),
    );

  resume
    .command('history [version]')
    .description('Audit trail of versions: created, approved, rejected, reopened, exported')
    .action(async (id: string | undefined) =>
      withContext(io, (ctx) => {
        const events = ctx.workspace.history(id ? findVersion(ctx, id).id : undefined);
        if (!events.length) return io.out('No activity yet.');
        for (const e of events) io.out(renderEvent(e));
      }),
    );

  resume
    .command('review [version]')
    .description(
      'Review and approve or reject draft versions (interactive terminal only; never for AI agents)',
    )
    .action(async (id: string | undefined) =>
      withContext(io, async (ctx) => {
        assertHumanTerminal(io, 'careerpilot resume review');
        const queue = id
          ? [findVersion(ctx, id)]
          : ctx.workspace.listVersions().filter((v) => v.status === 'draft');
        if (!queue.length)
          return io.out('No drafts to review. Create one with: careerpilot resume master');
        io.out(
          `${queue.length} version${queue.length === 1 ? '' : 's'} to review. Approving says every sentence is true about you and unlocks final export. CareerPilot never sends anything.`,
        );
        let approved = 0;
        let rejected = 0;
        outer: for (const start of queue) {
          const v = ctx.workspace.getVersion(start.id);
          if (v.status !== 'draft') {
            io.out(
              `${shortId(v.id)} is ${v.status}; reopen it first with: careerpilot resume reopen ${shortId(v.id)}`,
            );
            continue;
          }
          io.out('');
          printVersion(io, ctx, v, 'gregorian');
          for (;;) {
            const choice = (await io.ask('[a]pprove  [r]eject  [s]kip  [q]uit: ')).toLowerCase();
            if (choice === 'q') break outer;
            if (choice === 's' || choice === '') break;
            if (choice === 'r') {
              const reason = await io.ask('Reason (optional): ');
              ctx.workspace.reject(v.id, reason || null);
              io.out('Rejected.');
              rejected++;
              break;
            }
            if (choice === 'a') {
              const report = ctx.workspace.check(v.id);
              if (report.errors) {
                io.out('This version cannot be approved until these are fixed:');
                for (const line of renderReport(report)) io.out(line);
                break;
              }
              const code = approvalCode();
              const typed = await io.ask(`Type ${code} to approve this exact version: `);
              const codeConfirmed = typed.trim().toUpperCase() === code;
              if (!codeConfirmed) {
                io.out('Code did not match. Not approved.');
                continue;
              }
              try {
                ctx.workspace.approve(v.id, v.contentHash, {
                  stdinIsTty: io.interactive,
                  stdoutIsTty: io.interactive,
                  hostMarkers: hostMarkers(io.env),
                  codeConfirmed,
                });
              } catch (error) {
                if (!isCareerPilotError(error)) throw error;
                io.out(`Not approved: ${error.message}`);
                break;
              }
              io.out(
                `Approved ${shortId(v.id)}. Export it with: careerpilot resume export ${shortId(v.id)} --format docx`,
              );
              approved++;
              break;
            }
            io.out('Choose a, r, s or q.');
          }
        }
        io.out('');
        io.out(
          `Done: ${approved} approved, ${rejected} rejected. Audit trail: careerpilot resume history`,
        );
      }),
    );

  resume
    .command('reopen <version>')
    .description('Return an approved or rejected version to draft')
    .action(async (id: string) =>
      withContext(io, (ctx) => {
        const v = ctx.workspace.reopen(findVersion(ctx, id).id);
        io.out(
          `${shortId(v.id)} is a draft again. Review it with: careerpilot resume review ${shortId(v.id)}`,
        );
      }),
    );

  resume
    .command('export <version>')
    .description(
      'Export to Markdown, DOCX (English and Persian) or PDF (English; Persian is experimental)',
    )
    .requiredOption('--format <format>', EXPORT_FORMATS.join(', '))
    .option('--output <file>', 'output file (default: the documents folder in your data directory)')
    .option(
      '--calendar <calendar>',
      'gregorian (default) or persian: Jalali for full dates in Persian documents',
    )
    .option('--experimental-persian-pdf', 'try the experimental Persian PDF renderer (never final)')
    .option('--font <file>', 'with --experimental-persian-pdf: a .ttf font with Persian glyphs')
    .option('--json', 'machine-readable output')
    .action(
      async (
        id: string,
        o: {
          format: string;
          output?: string;
          calendar?: string;
          experimentalPersianPdf?: boolean;
          font?: string;
          json?: boolean;
        },
      ) =>
        withContext(io, async (ctx) => {
          if (!(EXPORT_FORMATS as readonly string[]).includes(o.format)) {
            throw new CareerPilotError(
              'VALIDATION',
              `--format must be one of ${EXPORT_FORMATS.join(', ')}`,
            );
          }
          if (o.calendar && o.calendar !== 'gregorian' && o.calendar !== 'persian') {
            throw new CareerPilotError('VALIDATION', '--calendar must be gregorian or persian');
          }
          const v = findVersion(ctx, id);
          const r = await exportVersion(ctx.workspace, ctx.paths, v.id, {
            format: o.format as ExportFormat,
            ...(o.output ? { output: o.output } : {}),
            ...(o.calendar ? { calendar: o.calendar as 'gregorian' | 'persian' } : {}),
            ...(o.font ? { persianFontPath: o.font } : {}),
            experimentalPersianPdf: o.experimentalPersianPdf === true,
          });
          if (o.json) return io.out(json(r));
          io.out(`${r.final ? 'Final' : 'Draft'} export written: ${r.file}`);
          if (!r.final)
            io.out(`Not final because ${r.reasons.join('; ')}. The file is marked DRAFT.`);
          if (r.gitWarning) io.err(`Warning: ${r.gitWarning}`);
          io.out('CareerPilot does not send this file anywhere. You decide where it goes.');
        }),
    );

  // ---- cover letters ---------------------------------------------------------------------------
  const letter = program
    .command('cover-letter')
    .description('Tailored cover letters (review and export them with the resume commands)');
  letter
    .command('create <job>')
    .description('A cover letter without AI, from the job title and company and your own facts')
    .option('--locale <locale>', 'en, fa or all (default: your resume languages)')
    .option('--json', 'machine-readable output')
    .action(async (jobId: string, o: { locale?: string; json?: boolean }) =>
      withContext(io, (ctx) => {
        const job = findJob(ctx, jobId);
        const results = locales(o.locale, ctx).map((l) => ctx.workspace.coverLetter(job.id, l));
        if (o.json) return io.out(json(results));
        for (const r of results) {
          reportSaved(io, ctx, r);
          if (r.version) io.out(renderPlainText(r.version.content, { draft: true }));
          io.out('');
        }
        io.out(
          'Ask your AI host for a richer letter (propose_cover_letter_draft); review with: careerpilot resume review',
        );
      }),
    );
}

function printVersion(
  io: CliIo,
  ctx: CareerPilotContext,
  v: DocumentVersion,
  calendar: 'gregorian' | 'persian',
): void {
  const job = jobOf(ctx, v);
  io.out(`=== ${label(ctx, v)}`);
  io.out(renderPlainText(v.content, { draft: v.status !== 'approved', calendar }));
  io.out('');
  io.out('Where every sentence comes from:');
  for (const line of renderClaimMap(v, ctx.workspace.facts(), job)) io.out(line);
  const summary = renderChangeSummary(v.changeSummary);
  if (summary.length) {
    io.out('');
    for (const line of summary) io.out(line);
  }
  io.out('');
  for (const line of renderReport(ctx.workspace.check(v.id))) io.out(line);
}
