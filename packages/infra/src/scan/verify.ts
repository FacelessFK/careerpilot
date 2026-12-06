import type { ProjectFolder, SourceVerification } from '@careerpilot/core';
import { readIncludedFile } from './read.js';
import type { ProjectScanRecord } from './types.js';

/** Shortest excerpt that is checked. */
export const MIN_EXCERPT = 20;

const norm = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

/**
 * Checks an excerpt an AI host cites as evidence. The file must be one the user's latest scan
 * included (so it was consented to and is not a secret), and the excerpt must really appear in
 * it now. Only a yes/no and a line number are returned; file content never leaves this function.
 */
export function verifyHostExcerpt(
  project: ProjectFolder | null,
  scan: ProjectScanRecord | null,
  path: string | undefined,
  excerpt: string | undefined,
): SourceVerification {
  const fail = (reason: string): SourceVerification => ({
    verified: false,
    projectId: project?.id ?? null,
    scanId: scan?.id ?? null,
    path: path ?? null,
    line: null,
    reason,
  });
  if (!project) return fail('no registered project was cited');
  if (!scan || scan.status !== 'completed') return fail('the project has not been scanned');
  if (!path || !excerpt) return fail('a file path and an exact excerpt are needed');
  const clean = path.replace(/\\/g, '/').replace(/^\.\//, '');
  if (!scan.report.included.some((f) => f.path === clean)) {
    return fail('that file was not part of the latest scan');
  }
  const needle = norm(excerpt);
  // A minimum length makes guessing file contents piece by piece impractical.
  if (needle.length < MIN_EXCERPT)
    return fail(`the excerpt must be at least ${MIN_EXCERPT} characters`);
  const r = readIncludedFile(scan.rootRealPath, clean, scan.limits.maxFileBytes);
  if (!r.ok) return fail(`the file could not be read (${r.reason})`);
  if (!norm(r.text).includes(needle)) return fail('the excerpt was not found in that file');
  const firstLine = norm(excerpt.split(/\r?\n/)[0] ?? '');
  const lines = r.text.split(/\r?\n/);
  const index = lines.findIndex((l) => norm(l).includes(firstLine));
  return {
    verified: true,
    projectId: project.id,
    scanId: scan.id,
    path: clean,
    line: index >= 0 ? index + 1 : null,
    reason: null,
  };
}
