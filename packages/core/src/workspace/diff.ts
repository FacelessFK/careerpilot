import type { WorkspaceContent } from './document.js';
import { renderPlainText } from './render.js';

export interface DiffLine {
  op: 'same' | 'added' | 'removed';
  text: string;
}

/** Line diff (longest common subsequence) of two rendered documents. */
export function diffLines(a: string[], b: string[]): DiffLine[] {
  const n = a.length;
  const m = b.length;
  // Lengths of the LCS of suffixes; documents are small (hundreds of lines).
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    const row = lcs[i] as number[];
    const next = lcs[i + 1] as number[];
    for (let j = m - 1; j >= 0; j--) {
      row[j] = a[i] === b[j] ? (next[j + 1] ?? 0) + 1 : Math.max(next[j] ?? 0, row[j + 1] ?? 0);
    }
  }
  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      out.push({ op: 'same', text: a[i] ?? '' });
      i++;
      j++;
    } else if ((lcs[i + 1]?.[j] ?? 0) >= (lcs[i]?.[j + 1] ?? 0)) {
      out.push({ op: 'removed', text: a[i++] ?? '' });
    } else {
      out.push({ op: 'added', text: b[j++] ?? '' });
    }
  }
  while (i < n) out.push({ op: 'removed', text: a[i++] ?? '' });
  while (j < m) out.push({ op: 'added', text: b[j++] ?? '' });
  return out;
}

export interface VersionComparison {
  lines: DiffLine[];
  added: number;
  removed: number;
  /** Claims (by sources) only in one of the versions. */
  claimsOnlyInA: number;
  claimsOnlyInB: number;
}

export function compareDocumentVersions(
  a: WorkspaceContent,
  b: WorkspaceContent,
): VersionComparison {
  const ra = renderPlainText(a, { draft: false }).split('\n');
  const rb = renderPlainText(b, { draft: false }).split('\n');
  const lines = diffLines(ra, rb);
  const keys = (d: WorkspaceContent) => {
    const all: string[] = [];
    if (d.kind === 'cover_letter')
      d.paragraphs.flat().forEach((c) => all.push(c.sources.join('|')));
    else {
      if (d.headline) all.push(d.headline.sources.join('|'));
      d.summary.forEach((c) => all.push(c.sources.join('|')));
      d.experience.forEach((e) => e.bullets.forEach((c) => all.push(c.sources.join('|'))));
      d.projects.forEach((p) => p.bullets.forEach((c) => all.push(c.sources.join('|'))));
      d.education.forEach((e) => e.bullets.forEach((c) => all.push(c.sources.join('|'))));
      d.achievements.forEach((c) => all.push(c.sources.join('|')));
    }
    return new Set(all);
  };
  const ka = keys(a);
  const kb = keys(b);
  return {
    lines,
    added: lines.filter((l) => l.op === 'added').length,
    removed: lines.filter((l) => l.op === 'removed').length,
    claimsOnlyInA: [...ka].filter((k) => !kb.has(k)).length,
    claimsOnlyInB: [...kb].filter((k) => !ka.has(k)).length,
  };
}
