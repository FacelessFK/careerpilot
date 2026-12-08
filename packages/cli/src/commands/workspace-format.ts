import {
  claimsOf,
  describeFact,
  type ChangeSummary,
  type CheckReport,
  type DocumentVersion,
  type FactSet,
  type JobMatch,
  type JobPosting,
  type VersionEvent,
  type WorkspaceDocument,
} from '@careerpilot/core';
import { shortId } from '../format.js';

export function versionLabel(
  v: DocumentVersion,
  doc: WorkspaceDocument,
  job: JobPosting | null,
): string {
  const kind = doc.kind === 'cover_letter' ? 'cover letter' : 'resume';
  const what =
    doc.purpose === 'master'
      ? 'master'
      : `for ${[job?.title, job?.company].filter(Boolean).join(' at ') || 'a job'}`;
  return `${shortId(v.id)}  v${v.number} ${kind} ${what} (${doc.locale === 'fa' ? 'Persian' : 'English'}) — ${v.status}${v.origin === 'host' ? ', drafted by AI host' : ''}`;
}

export function renderReport(r: CheckReport): string[] {
  if (!r.issues.length) return ['Checks: all passed.'];
  const lines = [
    `Checks: ${r.errors} error${r.errors === 1 ? '' : 's'}, ${r.warnings} warning${r.warnings === 1 ? '' : 's'}.`,
  ];
  for (const i of r.issues) {
    lines.push(
      `  ${i.severity === 'error' ? 'ERROR' : 'warn '} ${i.path ? `[${i.path}] ` : ''}${i.message}`,
    );
  }
  return lines;
}

/** Each claim with the facts it cites, so the user can check every sentence. */
export function renderClaimMap(
  v: DocumentVersion,
  facts: FactSet,
  job: JobPosting | null,
): string[] {
  const lines: string[] = [];
  for (const { claim } of claimsOf(v.content)) {
    lines.push(`  ${claim.id}: ${claim.text}`);
    if (claim.kind === 'courtesy') {
      lines.push('      no source (courtesy sentence): check that it claims nothing about you');
      continue;
    }
    for (const ref of claim.sources) {
      if (ref.startsWith('job:')) {
        lines.push(`      ← the job posting${job ? ` (${job.title ?? shortId(job.id)})` : ''}`);
        continue;
      }
      const f = facts.byRef.get(ref);
      if (!f) {
        lines.push(`      ← ${ref} (no longer in your profile)`);
        continue;
      }
      const text = f.text[v.content.locale] ?? f.text.en ?? f.text.fa ?? '';
      const showsText = f.kind === 'evidence' && text;
      lines.push(`      ← ${describeFact(f)}${showsText ? `: ${short(text)}` : ''}`);
    }
  }
  if (v.content.kind === 'resume') {
    for (const s of v.content.skills) {
      if (!s.sources.length) lines.push(`  skill ${s.name}: no source`);
    }
  }
  return lines;
}

export function renderChangeSummary(s: ChangeSummary | null): string[] {
  if (!s) return [];
  const lines: string[] = ['Changes compared with your master resume:'];
  const section = (title: string, items: string[]) => {
    if (!items.length) return;
    lines.push(`  ${title}:`);
    for (const i of items) lines.push(`    - ${i}`);
  };
  section(
    'Emphasized',
    s.emphasized.map((e) => `${e.item} (${e.reason})`),
  );
  section(
    'Reworded',
    s.modified.map((m) => `${m.claimId}: "${short(m.before ?? '')}" → "${short(m.after)}"`),
  );
  section(
    'Added',
    s.added.map((a) => `${a.claimId ? `${a.claimId}: ` : ''}${short(a.text)}`),
  );
  section(
    'Omitted',
    s.omitted.map((o) => `${o.item} (${o.reason})`),
  );
  if (s.requirements) {
    section('Job requirements covered', s.requirements.covered.map(short));
    section(
      'Job requirements not covered (no matching fact)',
      s.requirements.notCovered.map(short),
    );
  }
  if (s.hostNotes) lines.push(`  Explanation written by the AI host (not checked): ${s.hostNotes}`);
  if (lines.length === 1) lines.push('  none');
  return lines;
}

export function renderMatch(m: JobMatch): string[] {
  const lines = [
    `Fit: ${m.counts.strong} strong, ${m.counts.partial} partial, ${m.counts.gap} gaps, ${m.counts.unknown} to judge yourself.`,
  ];
  for (const r of m.requirements) {
    const tag = { strong: 'STRONG ', partial: 'partial', gap: 'GAP    ', unknown: '?      ' }[
      r.status
    ];
    lines.push(`  ${tag} [${r.kind}] ${short(r.text)} (line ${r.line})`);
    if (r.status !== 'strong') lines.push(`          ${r.note}`);
  }
  lines.push(m.note);
  return lines;
}

export function renderEvent(e: VersionEvent): string {
  const d = e.details;
  const extra =
    e.action === 'exported'
      ? ` ${String(d['format'])}${d['final'] === true ? ' final' : ' draft'} → ${String(d['file'])}`
      : e.action === 'rejected' && typeof d['reason'] === 'string' && d['reason'] !== ''
        ? ` (${d['reason']})`
        : '';
  return `${e.at}  ${shortId(e.versionId)}  ${e.action.padEnd(9)} by ${e.actor === 'host' ? 'AI host' : 'you (CLI)'}${extra}`;
}

function short(t: string): string {
  return t.length > 90 ? t.slice(0, 89) + '…' : t;
}
