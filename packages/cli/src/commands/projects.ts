import type { Command } from 'commander';
import { basename } from 'node:path';
import { homedir } from 'node:os';
import {
  AI_SHARING_LEVELS,
  CareerPilotError,
  proposalsFromAnalysis,
  type AiSharingLevel,
  type ProjectFolder,
} from '@careerpilot/core';
import {
  EXCLUSION_REASONS,
  previewScan,
  resolveProjectPath,
  runScan,
  uuidGenerator,
  type CareerPilotContext,
  type ProjectScanRecord,
  type ScanConsent,
  type ScanLimits,
  type ScanPreview,
} from '@careerpilot/infra';
import { withContext } from '../context.js';
import { bytes, json, shortId } from '../format.js';
import type { CliIo } from '../io.js';
import { renderFinding } from './evidence-format.js';
import { localeOption } from './shared.js';

export const SHARING_DISCLOSURE: Record<AiSharingLevel, string> = {
  none: 'AI hosts (Claude Code, Codex) get nothing about this project through CareerPilot, apart from its name and scan date.',
  summary:
    'AI hosts may read the scan summary through CareerPilot: detected languages, technologies, practices and their file paths, counts and git statistics. No file contents or excerpts.',
  excerpts:
    'AI hosts may read the scan summary and the short excerpts (up to 300 characters each) stored as evidence, for example a dependency line or a README paragraph. Full files are never returned.',
};

const AI_NOTE =
  "Anything returned to an AI host may be sent to its provider under the provider's own terms.";

interface LimitOptions {
  maxFiles?: string;
  maxDepth?: string;
  maxFileKb?: string;
  maxTotalMb?: string;
}

function limitsFrom(o: LimitOptions): Partial<ScanLimits> {
  const n = (v: string | undefined, name: string, scale = 1): number | undefined => {
    if (v === undefined) return undefined;
    const x = Number(v);
    if (!Number.isFinite(x) || x <= 0)
      throw new CareerPilotError('VALIDATION', `${name} must be a positive number`);
    return Math.floor(x * scale);
  };
  const out: Partial<ScanLimits> = {};
  const files = n(o.maxFiles, '--max-files');
  const depth = n(o.maxDepth, '--max-depth');
  const fileBytes = n(o.maxFileKb, '--max-file-kb', 1024);
  const total = n(o.maxTotalMb, '--max-total-mb', 1024 * 1024);
  if (files !== undefined) out.maxFiles = files;
  if (depth !== undefined) out.maxDepth = depth;
  if (fileBytes !== undefined) out.maxFileBytes = fileBytes;
  if (total !== undefined) out.maxTotalBytes = total;
  return out;
}

function addLimitOptions(cmd: Command): Command {
  return cmd
    .option('--max-files <n>', 'read at most this many files (default 5000)')
    .option('--max-depth <n>', 'folder depth limit (default 12)')
    .option('--max-file-kb <n>', 'skip files larger than this (default 512 KB)')
    .option('--max-total-mb <n>', 'read at most this much in total (default 32 MB)');
}

export function renderPreview(project: ProjectFolder, p: ScanPreview, all = false): string[] {
  const lines = [
    `Scan preview for "${project.name}" (${p.rootRealPath})`,
    `Nothing has been read yet except folder listings${p.ignoreFilesRead.length ? ` and ${p.ignoreFilesRead.join(', ')}` : ''}.`,
    '',
    `Will read ${p.totals.includedFiles} files (${bytes(p.totals.includedBytes)}): ` +
      Object.entries(p.totals.byCategory)
        .map(([k, v]) => `${v} ${k}`)
        .join(', '),
    `Excluded: ${p.totals.excludedEntries} files or folders`,
  ];
  for (const [reason, count] of Object.entries(p.totals.byReason)) {
    lines.push(
      `  ${String(count).padStart(5)}  ${EXCLUSION_REASONS[reason as keyof typeof EXCLUSION_REASONS]}`,
    );
  }
  if (p.hasGitDirectory)
    lines.push(
      'Git metadata (.git) will be read read-only: commit counts, dates and your authorship. No hooks or git programs run.',
    );
  if (p.truncated) lines.push('Some limits were reached; see the excluded list.');
  lines.push(
    `Limits: ${p.limits.maxFiles} files, depth ${p.limits.maxDepth}, ${bytes(p.limits.maxFileBytes)} per file, ${bytes(p.limits.maxTotalBytes)} total.`,
  );
  const shown = all ? Infinity : 15;
  lines.push('', 'Included files:');
  for (const f of p.included.slice(0, shown)) lines.push(`  ${f.path} (${bytes(f.size)})`);
  if (p.included.length > shown)
    lines.push(`  ... and ${p.included.length - shown} more (use --all)`);
  lines.push('', 'Excluded:');
  for (const e of p.excluded.slice(0, shown))
    lines.push(`  ${e.path}${e.kind === 'directory' ? '/' : ''}  [${e.reason}]`);
  if (p.excluded.length > shown)
    lines.push(`  ... and ${p.excluded.length - shown} more (use --all)`);
  return lines;
}

function projectHome(io: CliIo): string {
  return io.env['HOME'] ?? io.env['USERPROFILE'] ?? homedir();
}

async function askConsent(
  io: CliIo,
  project: ProjectFolder,
  confirm: string | undefined,
  preview: ScanPreview,
): Promise<ScanConsent> {
  const phrase = `scan ${project.name}`.toLowerCase();
  const at = new Date().toISOString();
  if (confirm !== undefined) {
    if (confirm.trim().toLowerCase() !== phrase) {
      throw new CareerPilotError(
        'VALIDATION',
        `Confirmation did not match. Pass exactly: --confirm "${phrase}"`,
      );
    }
    return { method: 'confirm_flag', at, previewHash: preview.previewHash };
  }
  if (!io.interactive) {
    throw new CareerPilotError(
      'NOT_INTERACTIVE',
      `Scanning needs your consent. Run this in a terminal, or pass --confirm "${phrase}" after reading the preview (careerpilot projects preview ${project.name}).`,
    );
  }
  const answer = await io.ask(`Type "${phrase}" to read these files (anything else cancels): `);
  if (answer.trim().toLowerCase() !== phrase) {
    throw new CareerPilotError('VALIDATION', 'Scan cancelled. Nothing was read.');
  }
  return { method: 'interactive', at, previewHash: preview.previewHash };
}

/** Stores a scan and its evidence proposals in one transaction. */
export function storeScan(
  ctx: CareerPilotContext,
  project: ProjectFolder,
  record: ProjectScanRecord,
): ReturnType<CareerPilotContext['evidence']['propose']> {
  return ctx.db.transaction(() => {
    ctx.scans.insert(record);
    ctx.service.markProjectScanned(project.id, record.finishedAt);
    const proposals = record.analysis
      ? proposalsFromAnalysis(record.analysis, project, record.id)
      : [];
    return ctx.evidence.propose(proposals, 'scanner');
  });
}

export function registerProjectCommands(program: Command, io: CliIo): void {
  const projects = program
    .command('projects')
    .description(
      'Register, preview and scan local project folders (read-only, always with your consent)',
    );

  projects
    .command('add <path>')
    .description(
      'Register a folder. This records the folder only; nothing is read until you scan it.',
    )
    .option('--name <name>', 'short name (default: folder name)')
    .option('--description <text>', 'what the project is')
    .option('--locale <locale>', 'language of --description')
    .action(async (path: string, o: { name?: string; description?: string; locale?: string }) =>
      withContext(io, ({ service, paths, db }) =>
        db.transaction(() => {
          const resolved = resolveProjectPath(path, { home: projectHome(io), dataDir: paths.root });
          const project = service.registerProjectFolder(
            { name: o.name ?? basename(resolved.path), path: resolved.path },
            resolved,
          );
          if (o.description) {
            service.setText({
              entityType: 'project_folder',
              entityId: project.id,
              field: 'description',
              locale: localeOption(o.locale, service.getProfile()?.defaultLocale),
              text: o.description,
            });
          }
          io.out(`Registered "${project.name}" (${project.path}). Nothing was read.`);
          io.out(
            `Next: careerpilot projects preview "${project.name}", then careerpilot projects scan "${project.name}".`,
          );
        }),
      ),
    );

  projects
    .command('list')
    .option('--json', 'machine-readable output')
    .action(async (o: { json?: boolean }) =>
      withContext(io, ({ service }) => {
        const list = service.listProjectFolders();
        if (o.json) return io.out(json(list));
        if (!list.length) return io.out('No project folders registered.');
        for (const p of list) {
          io.out(
            `${shortId(p.id)}  ${p.name.padEnd(20)} ${p.path}  [AI sharing: ${p.aiSharing}; last scan: ${p.lastScannedAt?.slice(0, 16).replace('T', ' ') ?? 'never'}]`,
          );
        }
      }),
    );

  addLimitOptions(
    projects
      .command('preview <project>')
      .description(
        'Show which files a scan would read and which are excluded, without reading them',
      )
      .option('--all', 'list every included and excluded path')
      .option('--json', 'machine-readable output'),
  ).action(async (name: string, o: LimitOptions & { all?: boolean; json?: boolean }) =>
    withContext(io, ({ service }) => {
      const project = service.findProjectFolder(name);
      const preview = previewScan(project.path, project.realPath, limitsFrom(o));
      if (o.json) return io.out(json(preview));
      for (const line of renderPreview(project, preview, o.all)) io.out(line);
    }),
  );

  addLimitOptions(
    projects
      .command('scan <project>')
      .description('Preview, ask for consent, then read the project read-only and propose evidence')
      .option(
        '--author-email <email...>',
        'your git author email(s), to count your own commits (default: profile email)',
      )
      .option('--no-git', 'do not read git metadata')
      .option('--confirm <phrase>', 'non-interactive consent: "scan <project name>"')
      .option('--json', 'print the stored scan summary as JSON'),
  ).action(
    async (
      name: string,
      o: LimitOptions & { authorEmail?: string[]; git: boolean; confirm?: string; json?: boolean },
    ) =>
      withContext(io, async (ctx) => {
        const project = ctx.service.findProjectFolder(name);
        const preview = previewScan(project.path, project.realPath, limitsFrom(o));
        if (!o.json)
          for (const line of renderPreview(project, preview).slice(
            0,
            12 + Object.keys(preview.totals.byReason).length,
          ))
            io.out(line);
        const consent = await askConsent(io, project, o.confirm, preview);
        const startedAt = new Date().toISOString();
        const identities =
          o.authorEmail ?? [ctx.service.getProfile()?.email].filter((e): e is string => !!e);
        const outcome = await runScan(preview, consent, { identities, skipGit: !o.git });
        const finishedAt = new Date().toISOString();
        const record: ProjectScanRecord = {
          id: uuidGenerator.newId(),
          projectId: project.id,
          status: 'completed',
          consent,
          limits: preview.limits,
          rootRealPath: preview.rootRealPath,
          previewHash: preview.previewHash,
          includedCount: outcome.report.included.length,
          excludedCount: outcome.report.excluded.length + outcome.report.skippedDuringScan.length,
          bytesRead: outcome.bytesRead,
          report: outcome.report,
          analysis: outcome.analysis,
          error: null,
          startedAt,
          finishedAt,
          createdAt: finishedAt,
          updatedAt: finishedAt,
        };
        const result = storeScan(ctx, project, record);
        if (o.json) {
          return io.out(
            json({
              scanId: record.id,
              analysis: record.analysis,
              evidence: {
                created: result.created,
                updated: result.updated,
                unchanged: result.unchanged,
                keptDecided: result.keptDecided,
              },
            }),
          );
        }
        io.out('');
        io.out(
          `Scanned ${record.includedCount} files (${bytes(record.bytesRead)}) read-only. Nothing in the project was changed or executed.`,
        );
        if (outcome.report.skippedDuringScan.length) {
          io.out(
            `${outcome.report.skippedDuringScan.length} previewed files were skipped while reading (changed, secret-looking or unreadable).`,
          );
        }
        io.out(
          `Findings: ${outcome.analysis.findings.length}. Evidence proposals: ${result.created} new, ${result.updated} updated, ${result.unchanged + result.keptDecided} unchanged.`,
        );
        for (const f of outcome.analysis.findings.slice(0, 12)) io.out(`  ${renderFinding(f)}`);
        if (outcome.analysis.findings.length > 12)
          io.out(`  ... see: careerpilot projects report "${project.name}"`);
        for (const w of outcome.analysis.warnings) io.out(`Note: ${w}`);
        io.out('');
        io.out(
          'Nothing is approved yet. Review the proposals in your own terminal with: careerpilot review',
        );
        io.out(
          `AI sharing for this project is "${project.aiSharing}": ${SHARING_DISCLOSURE[project.aiSharing]}`,
        );
        if (project.aiSharing === 'none')
          io.out(
            `To let Claude Code or Codex see the summary: careerpilot projects share "${project.name}" summary`,
          );
      }),
  );

  projects
    .command('report <project>')
    .description('Show the latest scan: findings, languages, dependencies, git and exclusions')
    .option('--files', 'list included, excluded and skipped files')
    .option('--json', 'machine-readable output')
    .action(async (name: string, o: { files?: boolean; json?: boolean }) =>
      withContext(io, ({ service, scans }) => {
        const project = service.findProjectFolder(name);
        const scan = scans.latest(project.id, false);
        if (!scan)
          throw new CareerPilotError('NOT_FOUND', `"${project.name}" has not been scanned yet`);
        if (o.json) return io.out(json(scan));
        const a = scan.analysis;
        io.out(
          `Scan of "${project.name}" on ${scan.finishedAt.slice(0, 16).replace('T', ' ')} UTC (${scan.status}, consent: ${scan.consent.method})`,
        );
        io.out(
          `Read ${scan.includedCount} files (${bytes(scan.bytesRead)}); excluded or skipped ${scan.excludedCount}.`,
        );
        if (!a) return;
        if (a.languages.length) {
          io.out('');
          io.out('Languages:');
          for (const l of a.languages.slice(0, 10))
            io.out(
              `  ${l.language.padEnd(12)} ${String(l.files).padStart(5)} files  ${bytes(l.bytes)}${l.share ? `  ${Math.round(l.share * 100)}%` : ''}`,
            );
        }
        if (a.dependencyCounts.length) {
          io.out('');
          io.out('Declared dependencies:');
          for (const d of a.dependencyCounts)
            io.out(`  ${d.ecosystem.padEnd(10)} ${d.runtime} runtime, ${d.dev} development`);
        }
        io.out('');
        io.out(
          'Findings (observed = seen directly; inferred = reasonable inference; nothing is approved until you review it):',
        );
        for (const f of a.findings) {
          io.out(`  ${renderFinding(f)}`);
          for (const e of f.evidence.slice(0, 2))
            io.out(
              `      ${e.path}${e.line ? `:${e.line}` : ''}${e.excerpt ? `  ${e.excerpt}` : ''}`,
            );
        }
        if (a.mentionsWithoutEvidence.length) {
          io.out('');
          io.out(
            'Mentioned only in documentation (not proposed, no code or configuration evidence):',
          );
          for (const m of a.mentionsWithoutEvidence) io.out(`  ${m.name} (${m.path})`);
        }
        if (a.git) {
          io.out('');
          io.out(
            a.git.available
              ? `Git: ${a.git.commitsCounted}${a.git.truncated ? '+' : ''} commits on ${a.git.branch ?? 'detached HEAD'}, ${a.git.authorCount} authors, ${a.git.userCommits} yours.`
              : `Git: ${a.git.note ?? 'not available'}`,
          );
        }
        for (const w of a.warnings) io.out(`Note: ${w}`);
        if (o.files) {
          io.out('');
          io.out('Included:');
          for (const f of scan.report.included) io.out(`  ${f.path}`);
          io.out('');
          io.out('Excluded:');
          for (const e of scan.report.excluded)
            io.out(`  ${e.path}${e.kind === 'directory' ? '/' : ''}  [${e.reason}]`);
          if (scan.report.skippedDuringScan.length) {
            io.out('');
            io.out('Skipped while reading:');
            for (const e of scan.report.skippedDuringScan) io.out(`  ${e.path}  [${e.reason}]`);
          }
        }
      }),
    );

  projects
    .command('share <project> <level>')
    .description(
      `Choose what AI hosts may read about a project through MCP: ${AI_SHARING_LEVELS.join(', ')}`,
    )
    .action(async (name: string, level: string) =>
      withContext(io, ({ service }) => {
        if (!(AI_SHARING_LEVELS as readonly string[]).includes(level)) {
          throw new CareerPilotError(
            'VALIDATION',
            `Level must be one of: ${AI_SHARING_LEVELS.join(', ')}`,
          );
        }
        const updated = service.setProjectSharing(name, level as AiSharingLevel);
        io.out(`AI sharing for "${updated.name}" is now "${updated.aiSharing}".`);
        io.out(SHARING_DISCLOSURE[updated.aiSharing]);
        if (updated.aiSharing !== 'none') io.out(AI_NOTE);
      }),
    );

  projects
    .command('remove <nameOrId>')
    .description(
      'Unregister a folder. The folder and its files are not touched; its evidence is kept.',
    )
    .action(async (nameOrId: string) =>
      withContext(io, ({ service }) => {
        const project = service.findProjectFolder(nameOrId);
        const removed = service.unregisterProjectFolder(project.id);
        io.out(`Unregistered "${removed.name}". Your files were not touched.`);
      }),
    );
}
