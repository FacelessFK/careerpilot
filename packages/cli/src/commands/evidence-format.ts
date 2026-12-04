import type { EvidenceEvent, EvidenceItem, Finding, ProfileUpdate } from '@careerpilot/core';
import { shortId } from '../format.js';

const BASIS_LABEL: Record<EvidenceItem['basis'], string> = {
  observed: 'observed directly',
  inferred: 'inference',
  unsupported: 'unsupported (no verifiable source)',
};

export function renderFinding(f: Finding): string {
  return `[${f.basis}/${f.confidence}] ${f.name}: ${f.summary}`;
}

export function renderProfileUpdate(u: ProfileUpdate): string[] {
  switch (u.target) {
    case 'contact':
      return [
        u.fullName ? `name: ${u.fullName}` : '',
        u.email ? `email: ${u.email}` : '',
        u.phone ? `phone: ${u.phone}` : '',
        ...(u.links ?? []).map((l) => `link: ${l.label} ${l.url}`),
      ].filter(Boolean);
    case 'experience':
      return [
        `employer: ${u.employerName || '(missing)'}`,
        `title: ${u.title || '(missing)'}`,
        `start: ${u.startDate ?? '(missing)'}  end: ${u.current ? 'present' : (u.endDate ?? '(none)')}`,
        u.dateText ? `dates as written: ${u.dateText}` : '',
      ].filter(Boolean);
    case 'education':
      return [
        `institution: ${u.institution || '(missing)'}`,
        `degree: ${u.degree ?? '(none)'}`,
        u.fieldOfStudy ? `field: ${u.fieldOfStudy}` : '',
        u.startDate || u.endDate ? `dates: ${u.startDate ?? '?'} – ${u.endDate ?? '?'}` : '',
      ].filter(Boolean);
    case 'language':
      return [`language: ${u.languageCode}`, `level: ${u.proficiency ?? '(missing)'}`];
  }
}

export function renderSource(item: EvidenceItem): string {
  const s = item.source;
  const where = s.path ? `${s.path}${s.line ? `:${s.line}` : ''}` : s.type;
  return `${s.type.replace('_', ' ')}: ${where}${s.reference ? ` (${s.reference})` : ''}`;
}

/** Full card shown in review and `evidence show`. Excerpts are untrusted text, shown quoted. */
export function renderEvidence(item: EvidenceItem): string[] {
  const lines = [
    `${shortId(item.id)}  ${item.subject}  [${item.kind}]`,
    `  ${item.description}`,
    `  Basis: ${BASIS_LABEL[item.basis]} · confidence ${item.confidence} · status ${item.status} · from ${item.origin.replace('_', ' ')}`,
    `  Source: ${renderSource(item)}`,
  ];
  if (item.source.excerpt)
    lines.push(`  Excerpt (untrusted text): "${item.source.excerpt.replace(/\s+/g, ' ')}"`);
  if (item.profileUpdate) {
    lines.push('  Proposed profile change:');
    for (const l of renderProfileUpdate(item.profileUpdate)) lines.push(`    ${l}`);
  }
  if (item.userNote) lines.push(`  Your note: ${item.userNote}`);
  if (item.edited) lines.push('  (edited by you)');
  return lines;
}

export function renderEvent(e: EvidenceEvent, subject: string | undefined): string {
  const check = e.details['check'] as { hostMarkers?: string[] } | undefined;
  const extra =
    e.action === 'approved' && check
      ? ` terminal check passed${check.hostMarkers?.length ? ' (host markers!)' : ''}`
      : e.action === 'rejected' && typeof e.details['reason'] === 'string'
        ? ` reason: ${e.details['reason']}`
        : e.action === 'applied' && typeof e.details['summary'] === 'string'
          ? ` ${e.details['summary']}`
          : '';
  return `${e.at.slice(0, 19).replace('T', ' ')}  ${e.action.padEnd(9)} by ${e.actor.padEnd(13)} ${shortId(e.evidenceId)} ${subject ?? ''}  #${e.contentHash.slice(0, 8)}${extra}`;
}
