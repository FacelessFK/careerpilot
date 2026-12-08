import { randomInt } from 'node:crypto';
import type { Command } from 'commander';
import {
  addApprovedSkill,
  applyProfileUpdate,
  CareerPilotError,
  CONFIDENCE_LEVELS,
  EVIDENCE_KINDS,
  EVIDENCE_STATUSES,
  isCareerPilotError,
  parsePartialDate,
  parseResume,
  type ConfidenceLevel,
  type EvidenceEdit,
  type EvidenceFilter,
  type EvidenceItem,
  type ProfileUpdate,
} from '@careerpilot/core';
import { extractResumeFile, uuidGenerator, type CareerPilotContext } from '@careerpilot/infra';
import { resolveId, withContext } from '../context.js';
import { json, shortId } from '../format.js';
import type { CliIo } from '../io.js';
import { renderEvent, renderEvidence } from './evidence-format.js';

/**
 * Environment variables set by AI coding agents in the shells they run. `careerpilot review`
 * refuses to run when any is present.
 * - CLAUDECODE, CLAUDE_CODE_ENTRYPOINT: observed in Claude Code shells (2026-12).
 * - CODEX_SANDBOX, CODEX_SANDBOX_NETWORK_DISABLED, CODEX_THREAD_ID, CODEX_CI: present in the
 *   Codex CLI 0.174.0 binary; not observed in a live Codex session (see docs/AI_HOSTS_AND_MCP.md).
 * - AI_AGENT: a generic marker some agent shells set.
 * This is defence in depth only: an agent with unrestricted shell access could unset them.
 */
export const AI_HOST_ENV_MARKERS = [
  'CLAUDECODE',
  'CLAUDE_CODE_ENTRYPOINT',
  'CODEX_SANDBOX',
  'CODEX_SANDBOX_NETWORK_DISABLED',
  'CODEX_THREAD_ID',
  'CODEX_CI',
  'AI_AGENT',
] as const;

export function hostMarkers(env: NodeJS.ProcessEnv): string[] {
  return AI_HOST_ENV_MARKERS.filter((k) => env[k] !== undefined && env[k] !== '');
}

/** Refuses to run approvals outside a person's own interactive terminal. */
export function assertHumanTerminal(io: CliIo, command = 'careerpilot review'): void {
  if (!io.interactive) {
    throw new CareerPilotError(
      'NOT_INTERACTIVE',
      `${command} needs an interactive terminal (keyboard input and screen output). It cannot run from scripts, pipes or AI agents.`,
    );
  }
  const markers = hostMarkers(io.env);
  if (markers.length) {
    throw new CareerPilotError(
      'NOT_INTERACTIVE',
      `${command} refuses to run inside an AI agent session (found ${markers.join(', ')}). Open your own terminal and run it there.`,
    );
  }
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function approvalCode(): string {
  let code = '';
  for (let i = 0; i < 4; i++) code += CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length));
  return code;
}

/** Why an approved profile update could not be applied yet, or null when it can be. */
export function profileUpdateProblem(u: ProfileUpdate | null): string | null {
  if (!u) return null;
  switch (u.target) {
    case 'experience':
      if (!u.employerName || !u.title)
        return 'Add the employer and title first (choose e to edit).';
      if (!u.startDate)
        return 'Add a start date as YYYY or YYYY-MM first (choose e to edit). Jalali dates must be entered as Gregorian.';
      return null;
    case 'education':
      return u.institution ? null : 'Add the institution first (choose e to edit).';
    case 'language':
      return u.proficiency
        ? null
        : 'Set the level (native, c2, c1, b2, b1, a2 or a1) first (choose e to edit).';
    case 'contact':
      return null;
  }
}

function filterFrom(
  ctx: CareerPilotContext,
  o: { status?: string; kind?: string; project?: string },
): EvidenceFilter {
  const f: EvidenceFilter = {};
  if (o.status) {
    if (!(EVIDENCE_STATUSES as readonly string[]).includes(o.status))
      throw new CareerPilotError(
        'VALIDATION',
        `--status must be one of ${EVIDENCE_STATUSES.join(', ')}`,
      );
    f.status = o.status as EvidenceFilter['status'] & string;
  }
  if (o.kind) {
    if (!(EVIDENCE_KINDS as readonly string[]).includes(o.kind))
      throw new CareerPilotError(
        'VALIDATION',
        `--kind must be one of ${EVIDENCE_KINDS.join(', ')}`,
      );
    f.kind = o.kind as EvidenceFilter['kind'] & string;
  }
  if (o.project) f.projectId = ctx.service.findProjectFolder(o.project).id;
  return f;
}

async function editItem(
  io: CliIo,
  ctx: CareerPilotContext,
  item: EvidenceItem,
): Promise<EvidenceItem> {
  io.out('Press Enter to keep a value.');
  const patch: EvidenceEdit = {};
  const subject = await io.ask(`Subject [${item.subject}]: `);
  if (subject) patch.subject = subject;
  const description = await io.ask('Description (Enter keeps the current text): ');
  if (description) patch.description = description;
  const confidence = await io.ask(
    `Confidence (${CONFIDENCE_LEVELS.join('/')}) [${item.confidence}]: `,
  );
  if (confidence) {
    if (!(CONFIDENCE_LEVELS as readonly string[]).includes(confidence))
      throw new CareerPilotError('VALIDATION', 'Confidence must be high, medium or low');
    patch.confidence = confidence as ConfidenceLevel;
  }
  const note = await io.ask(
    `Your note or justification${item.userNote ? ` [${item.userNote}]` : ''} ("-" clears): `,
  );
  if (note === '-') patch.userNote = null;
  else if (note) patch.userNote = note;
  const u = item.profileUpdate;
  if (u) {
    const pu: NonNullable<EvidenceEdit['profileUpdate']> = {};
    const field = async (
      label: string,
      current: string | null | undefined,
    ): Promise<string | undefined> => {
      const v = await io.ask(`${label} [${current ?? ''}]: `);
      return v || undefined;
    };
    const date = async (
      label: string,
      current: string | null,
    ): Promise<string | null | undefined> => {
      const v = await io.ask(`${label} as YYYY or YYYY-MM [${current ?? ''}] ("-" clears): `);
      if (!v) return undefined;
      if (v === '-') return null;
      if (!parsePartialDate(v)) throw new CareerPilotError('VALIDATION', `Not a date: ${v}`);
      return v;
    };
    if (u.target === 'experience') {
      const employer = await field('Employer', u.employerName);
      const title = await field('Title', u.title);
      const start = await date('Start date', u.startDate);
      const current = await io.ask(`Current position? (y/n) [${u.current ? 'y' : 'n'}]: `);
      const end =
        current.toLowerCase() === 'y' || (current === '' && u.current)
          ? null
          : await date('End date', u.endDate);
      if (employer) pu.employerName = employer;
      if (title) pu.title = title;
      if (start !== undefined) pu.startDate = start;
      if (current) pu.current = current.toLowerCase() === 'y';
      if (end !== undefined) pu.endDate = end;
      if (pu.current) pu.endDate = null;
    } else if (u.target === 'education') {
      const inst = await field('Institution', u.institution);
      const degree = await field('Degree', u.degree);
      const fieldOfStudy = await field('Field of study', u.fieldOfStudy);
      const start = await date('Start date', u.startDate);
      const end = await date('End date', u.endDate);
      if (inst) pu.institution = inst;
      if (degree) pu.degree = degree;
      if (fieldOfStudy) pu.fieldOfStudy = fieldOfStudy;
      if (start !== undefined) pu.startDate = start;
      if (end !== undefined) pu.endDate = end;
    } else if (u.target === 'language') {
      const level = await field('Level (native, c2, c1, b2, b1, a2, a1)', u.proficiency);
      if (level) {
        if (!['native', 'c2', 'c1', 'b2', 'b1', 'a2', 'a1'].includes(level.toLowerCase()))
          throw new CareerPilotError('VALIDATION', 'Unknown level');
        pu.proficiency = level.toLowerCase();
      }
    } else {
      const fullName = await field('Name', u.fullName);
      const email = await field('Email', u.email);
      const phone = await field('Phone', u.phone);
      if (fullName) pu.fullName = fullName;
      if (email) pu.email = email;
      if (phone) pu.phone = phone;
    }
    if (Object.keys(pu).length) patch.profileUpdate = pu;
  }
  if (Object.keys(patch).length === 0) {
    io.out('Nothing changed.');
    return item;
  }
  const next = ctx.evidence.edit(item.id, patch);
  io.out('Saved. Edited items always return to "proposed" until you approve them again.');
  return next;
}

async function approveItem(
  io: CliIo,
  ctx: CareerPilotContext,
  item: EvidenceItem,
): Promise<EvidenceItem | null> {
  const problem = profileUpdateProblem(item.profileUpdate);
  if (problem) {
    io.out(problem);
    return null;
  }
  if (item.basis === 'unsupported' && !item.userNote) {
    io.out(
      'This item has no verifiable source. Add your own note explaining how you can back it up (choose e to edit), then approve.',
    );
    return null;
  }
  if (item.basis === 'inferred') {
    io.out(
      'This is an inference, not something CareerPilot observed directly. Approve it only if you know it is true.',
    );
  }
  const code = approvalCode();
  const typed = await io.ask(`Type ${code} to approve this exact content: `);
  const codeConfirmed = typed.trim().toUpperCase() === code;
  if (!codeConfirmed) {
    io.out('Code did not match. Not approved.');
    return null;
  }
  const approved = ctx.evidence.approve(item.id, item.contentHash, {
    stdinIsTty: io.interactive,
    stdoutIsTty: io.interactive,
    hostMarkers: hostMarkers(io.env),
    codeConfirmed,
  });
  io.out(`Approved ${shortId(approved.id)}.`);
  try {
    if (approved.profileUpdate) {
      const r = ctx.db.transaction(() => {
        const result = applyProfileUpdate(ctx.service, approved);
        ctx.evidence.recordApplied(approved.id, {
          summary: result.summary,
          entityId: result.entityId,
          applied: result.applied,
        });
        return result;
      });
      io.out(`Profile: ${r.summary}.`);
    } else if (approved.kind === 'skill') {
      const add = await io.ask(`Also add ${approved.subject} to your profile skills? (y/N): `);
      if (add.toLowerCase() === 'y') {
        const r = ctx.db.transaction(() => {
          const result = addApprovedSkill(ctx.service, approved);
          ctx.evidence.recordApplied(approved.id, {
            summary: result.summary,
            entityId: result.entityId,
            applied: result.applied,
          });
          return result;
        });
        io.out(`Profile: ${r.summary}.`);
      }
    }
  } catch (error) {
    if (!isCareerPilotError(error)) throw error;
    io.out(`Approved, but the profile was not changed: ${error.message}`);
  }
  return approved;
}

export function registerEvidenceCommands(program: Command, io: CliIo): void {
  program
    .command('review')
    .description(
      'Review, edit, approve or reject proposed evidence (interactive terminal only; never for AI agents)',
    )
    .option('--history', 'show the approval and edit audit trail instead')
    .option('--limit <n>', 'with --history: number of entries', '50')
    .option('--project <project>', 'only items from this project')
    .option('--kind <kind>', `only this kind: ${EVIDENCE_KINDS.join(', ')}`)
    .action(async (o: { history?: boolean; limit: string; project?: string; kind?: string }) =>
      withContext(io, async (ctx) => {
        if (o.history) {
          const subjects = new Map(ctx.evidence.list().map((i) => [i.id, i.subject]));
          const events = ctx.evidence.history().slice(-Math.max(1, Number(o.limit) || 50));
          if (!events.length) return io.out('No evidence activity yet.');
          for (const e of events) io.out(renderEvent(e, subjects.get(e.evidenceId)));
          return;
        }
        assertHumanTerminal(io);
        const items = ctx.evidence.list({ ...filterFrom(ctx, o), status: 'proposed' });
        if (!items.length)
          return io.out('Nothing to review. Scan a project or import a resume first.');
        io.out(
          `${items.length} proposed item${items.length === 1 ? '' : 's'}. Approving an item says it is true about you; for project items, that you did this work yourself.`,
        );
        const tally = { approved: 0, rejected: 0, edited: 0, skipped: 0 };
        let index = 0;
        outer: for (const start of items) {
          index++;
          let item = ctx.evidence.get(start.id);
          for (;;) {
            io.out('');
            io.out(`(${index}/${items.length})`);
            for (const line of renderEvidence(item)) io.out(line);
            const choice = (
              await io.ask('[a]pprove  [e]dit  [r]eject  [s]kip  [q]uit: ')
            ).toLowerCase();
            if (choice === 'q') break outer;
            if (choice === 's' || choice === '') {
              tally.skipped++;
              break;
            }
            if (choice === 'r') {
              const reason = await io.ask('Reason (optional): ');
              ctx.evidence.reject(item.id, reason || null);
              io.out('Rejected.');
              tally.rejected++;
              break;
            }
            if (choice === 'e') {
              try {
                const next = await editItem(io, ctx, item);
                if (next.contentHash !== item.contentHash) tally.edited++;
                item = next;
              } catch (error) {
                if (!isCareerPilotError(error)) throw error;
                io.out(`Not saved: ${error.message}`);
              }
              continue;
            }
            if (choice === 'a') {
              const approved = await approveItem(io, ctx, item);
              if (approved) {
                tally.approved++;
                break;
              }
              continue;
            }
            io.out('Choose a, e, r, s or q.');
          }
        }
        io.out('');
        io.out(
          `Done: ${tally.approved} approved, ${tally.rejected} rejected, ${tally.edited} edited, ${tally.skipped} skipped. See the audit trail with: careerpilot review --history`,
        );
      }),
    );

  const evidence = program
    .command('evidence')
    .description('Inspect the evidence bank (read-only; decisions happen in careerpilot review)');

  evidence
    .command('list')
    .option('--status <status>', `filter: ${EVIDENCE_STATUSES.join(', ')}`)
    .option('--kind <kind>', `filter: ${EVIDENCE_KINDS.join(', ')}`)
    .option('--project <project>', 'filter by project')
    .option('--json', 'machine-readable output')
    .action(async (o: { status?: string; kind?: string; project?: string; json?: boolean }) =>
      withContext(io, (ctx) => {
        const items = ctx.evidence.list(filterFrom(ctx, o));
        if (o.json) return io.out(json(items));
        if (!items.length) return io.out('No evidence items.');
        for (const i of items) {
          io.out(
            `${shortId(i.id)}  ${i.status.padEnd(8)} ${`${i.basis}/${i.confidence}`.padEnd(18)} ${i.kind.padEnd(13)} ${i.subject}`,
          );
        }
      }),
    );

  evidence
    .command('show <id>')
    .description('Show one item with its full history')
    .option('--json', 'machine-readable output')
    .action(async (id: string, o: { json?: boolean }) =>
      withContext(io, (ctx) => {
        const item = resolveId(ctx.evidence.list(), id, 'evidence');
        const events = ctx.evidence.history(item.id);
        if (o.json) return io.out(json({ item, events }));
        for (const line of renderEvidence(item)) io.out(line);
        io.out('');
        io.out('History:');
        for (const e of events) io.out(`  ${renderEvent(e, undefined)}`);
      }),
    );

  evidence
    .command('skills')
    .description('Skills with their evidence strength (verified, supported or claimed)')
    .option('--json', 'machine-readable output')
    .action(async (o: { json?: boolean }) =>
      withContext(io, (ctx) => {
        const list = ctx.evidence.skillSummary();
        if (o.json) return io.out(json(list));
        if (!list.length) return io.out('No skill evidence yet.');
        io.out(
          'verified = approved and directly observed; supported = approved; claimed = proposed only',
        );
        for (const s of list)
          io.out(
            `  ${s.confidence.padEnd(9)} ${s.subject.padEnd(24)} ${s.approved} approved, ${s.proposed} proposed, ${s.rejected} rejected, ${s.sources} source${s.sources === 1 ? '' : 's'}`,
          );
      }),
    );

  evidence
    .command('reopen <id>')
    .description('Return an approved or rejected item to the review queue')
    .action(async (id: string) =>
      withContext(io, (ctx) => {
        const item = resolveId(ctx.evidence.list(), id, 'evidence');
        ctx.evidence.reopen(item.id);
        io.out(
          `${shortId(item.id)} is back in the review queue. Profile changes already applied are kept; edit your profile if needed.`,
        );
      }),
    );

  const resume = program
    .command('resume')
    .description('Import existing resumes as proposed evidence');

  resume
    .command('import <file>')
    .description('Import a Markdown, text, DOCX or text-based PDF resume (English or Persian)')
    .option('--json', 'machine-readable output')
    .action(async (file: string, o: { json?: boolean }) =>
      withContext(io, async (ctx) => {
        const extracted = await extractResumeFile(file);
        const now = new Date().toISOString();
        const importId = uuidGenerator.newId();
        const parsed =
          extracted.quality === 'unreadable'
            ? null
            : parseResume(extracted.text, {
                importId,
                fileName: extracted.fileName,
                contentHash: extracted.sha256,
              });
        const warnings = [...extracted.warnings, ...(parsed?.warnings ?? [])];
        const result = ctx.db.transaction(() => {
          ctx.imports.insert({
            id: importId,
            fileName: extracted.fileName,
            format: extracted.format,
            sizeBytes: extracted.sizeBytes,
            sha256: extracted.sha256,
            locale: parsed?.locale ?? null,
            quality: extracted.quality,
            pageCount: extracted.pageCount,
            extractedText: extracted.text,
            warnings,
            createdAt: now,
            updatedAt: now,
          });
          return parsed ? ctx.evidence.propose(parsed.proposals, 'resume_import') : null;
        });
        if (o.json) {
          return io.out(
            json({
              importId,
              format: extracted.format,
              quality: extracted.quality,
              locale: parsed?.locale ?? null,
              warnings,
              proposals: result
                ? {
                    created: result.created,
                    updated: result.updated,
                    unchanged: result.unchanged,
                    keptDecided: result.keptDecided,
                  }
                : null,
            }),
          );
        }
        io.out(
          `Imported ${extracted.fileName} (${extracted.format}${extracted.pageCount ? `, ${extracted.pageCount} pages` : ''}).`,
        );
        for (const w of warnings) io.out(`Note: ${w}`);
        if (!parsed || !result) {
          io.out(
            'No text could be extracted reliably, so nothing was proposed. CareerPilot does not guess content.',
          );
          return;
        }
        io.out(
          `Language: ${parsed.locale === 'fa' ? 'Persian' : 'English'}. Sections: ${parsed.sections.map((s) => s.section).join(', ')}.`,
        );
        io.out(
          `Proposals: ${result.created} new, ${result.updated} updated, ${result.unchanged + result.keptDecided} unchanged. Each one points to its line in the file.`,
        );
        io.out('Nothing is added to your profile until you approve it with: careerpilot review');
      }),
    );

  resume
    .command('list')
    .description('List imported resumes')
    .option('--json', 'machine-readable output')
    .action(async (o: { json?: boolean }) =>
      withContext(io, (ctx) => {
        const list = ctx.imports.list().map(({ extractedText: _t, ...rest }) => rest);
        if (o.json) return io.out(json(list));
        if (!list.length) return io.out('No resumes imported.');
        for (const i of list)
          io.out(
            `${shortId(i.id)}  ${i.createdAt.slice(0, 10)}  ${i.format.padEnd(8)} ${i.quality.padEnd(10)} ${i.fileName}`,
          );
      }),
    );

  resume
    .command('show <id>')
    .description('Show the text extracted from an imported resume, with line numbers')
    .action(async (id: string) =>
      withContext(io, (ctx) => {
        const item = resolveId(ctx.imports.list(), id, 'resume import');
        item.extractedText
          .split('\n')
          .forEach((line, i) => io.out(`${String(i + 1).padStart(4)}  ${line}`));
      }),
    );
}
