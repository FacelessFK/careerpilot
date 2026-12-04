import { realpathSync } from 'node:fs';
import {
  analyzeProject,
  CareerPilotError,
  type ProjectAnalysis,
  type ScannedFile,
} from '@careerpilot/core';
import { readGitSummary } from './git.js';
import { samePath } from './preview.js';
import { readIncludedFile } from './read.js';
import type { ExcludedEntry, ScanConsent, ScanPreview, ScanReport } from './types.js';

export interface ScanOutcome {
  files: ScannedFile[];
  report: ScanReport;
  analysis: ProjectAnalysis;
  bytesRead: number;
}

export interface RunScanOptions {
  identities: readonly string[];
  /** Skip git metadata even when a .git folder exists. */
  skipGit?: boolean;
}

/**
 * Reads exactly the files the user saw in the preview and consented to, then analyses them.
 * Files added after the preview are not read. Every read goes through readIncludedFile.
 */
export async function runScan(
  preview: ScanPreview,
  consent: ScanConsent,
  options: RunScanOptions,
): Promise<ScanOutcome> {
  if (consent.previewHash !== preview.previewHash) {
    throw new CareerPilotError(
      'INVALID_STATE',
      'The consent does not match this preview. Preview the scan again.',
    );
  }
  let rootReal: string;
  try {
    rootReal = realpathSync.native(preview.rootPath);
  } catch {
    throw new CareerPilotError('NOT_FOUND', `Project folder not found: ${preview.rootPath}`);
  }
  if (!samePath(rootReal, preview.rootRealPath)) {
    throw new CareerPilotError(
      'UNSAFE_PATH',
      'The project folder changed after the preview. Scan again.',
    );
  }
  const files: ScannedFile[] = [];
  const skipped: ExcludedEntry[] = [];
  let bytesRead = 0;
  for (const f of preview.included) {
    if (bytesRead + f.size > preview.limits.maxTotalBytes) {
      skipped.push({ path: f.path, kind: 'file', reason: 'total_bytes_limit' });
      continue;
    }
    const r = readIncludedFile(rootReal, f.path, preview.limits.maxFileBytes);
    if (!r.ok) {
      skipped.push({ path: f.path, kind: 'file', reason: r.reason });
      continue;
    }
    bytesRead += r.bytes;
    files.push({ path: f.path, size: r.bytes, content: r.text });
  }
  const git =
    preview.hasGitDirectory && !options.skipGit
      ? await readGitSummary(rootReal, { identities: options.identities })
      : null;
  const analysis = analyzeProject({ files, git });
  const skippedPaths = new Set(skipped.map((s) => s.path));
  return {
    files,
    bytesRead,
    analysis,
    report: {
      included: preview.included.filter((f) => !skippedPaths.has(f.path)),
      excluded: preview.excluded,
      skippedDuringScan: skipped,
      ignoreFilesRead: preview.ignoreFilesRead,
      truncated: preview.truncated,
    },
  };
}
