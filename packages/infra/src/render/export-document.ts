import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import {
  CareerPilotError,
  renderMarkdown,
  slugify,
  type CalendarChoice,
  type DocumentVersion,
  type WorkspaceDocument,
  type WorkspaceService,
} from '@careerpilot/core';
import {
  ensurePrivateDir,
  findEnclosingGitRoot,
  makePrivateFile,
  type DataPaths,
} from '../paths.js';
import { renderDocx } from './docx-writer.js';
import { renderPdf } from './pdf-writer.js';

export const EXPORT_FORMATS = ['md', 'docx', 'pdf'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

export interface ExportRequest {
  format: ExportFormat;
  /** Output file. Defaults to <data dir>/documents/<name>. */
  output?: string;
  calendar?: CalendarChoice;
  /** Experimental Persian PDF: path of a font with Persian glyphs. */
  persianFontPath?: string;
  experimentalPersianPdf?: boolean;
}

export interface ExportResult {
  file: string;
  bytes: number;
  final: boolean;
  /** Why the export is a draft (empty when final). */
  reasons: string[];
  experimental: boolean;
  /** Set when the file was written inside a Git working tree. */
  gitWarning: string | null;
}

export function exportFileName(
  doc: WorkspaceDocument,
  version: DocumentVersion,
  company: string | null,
  format: ExportFormat,
  final: boolean,
): string {
  const kind = doc.kind === 'cover_letter' ? 'cover-letter' : 'resume';
  const what = doc.purpose === 'master' ? 'master' : slugify(company ?? 'job') || 'job';
  return `${kind}-${what}-${doc.locale}-v${version.number}${final ? '' : '-draft'}.${format}`;
}

/**
 * Exports one version. Only an approved version whose checks still pass is exported as final;
 * anything else is written with a visible "DRAFT - not approved" notice and "-draft" in its name.
 * Every export is recorded in the version's audit trail.
 */
export async function exportVersion(
  workspace: WorkspaceService,
  paths: DataPaths,
  versionId: string,
  request: ExportRequest,
): Promise<ExportResult> {
  const version = workspace.getVersion(versionId);
  const doc = workspace.getDocument(version.documentId);
  const job = doc.jobId ? workspace.getJob(doc.jobId) : null;
  const state = workspace.exportState(version.id);
  const experimental = request.format === 'pdf' && doc.locale === 'fa';
  if (experimental && !request.experimentalPersianPdf) {
    throw new CareerPilotError(
      'VALIDATION',
      'Persian PDF is not supported yet; DOCX is the supported Persian format. To try the experimental Persian PDF, add --experimental-persian-pdf --font <file.ttf>.',
    );
  }
  if (experimental && !request.persianFontPath) {
    throw new CareerPilotError(
      'VALIDATION',
      'The experimental Persian PDF needs --font <file.ttf> with Persian glyphs (for example Vazirmatn).',
    );
  }
  // An experimental rendering is never marked final: its layout has not been verified.
  const final = state.final && !experimental;
  const reasons = experimental
    ? [...state.reasons, 'experimental Persian PDF rendering']
    : state.reasons;
  const title = `${version.content.contact.fullName} - ${doc.kind === 'cover_letter' ? 'Cover letter' : 'Resume'}${job?.company ? ` - ${job.company}` : ''}`;
  const render = { draft: !final, ...(request.calendar ? { calendar: request.calendar } : {}) };
  let bytes: Uint8Array;
  switch (request.format) {
    case 'md':
      bytes = new TextEncoder().encode(renderMarkdown(version.content, render));
      break;
    case 'docx':
      bytes = renderDocx(version.content, { ...render, title, createdAt: version.createdAt });
      break;
    case 'pdf':
      bytes = await renderPdf(version.content, {
        ...render,
        title,
        createdAt: version.createdAt,
        ...(request.persianFontPath ? { persianFontPath: request.persianFontPath } : {}),
      });
      break;
  }
  let file: string;
  const name = exportFileName(doc, version, job?.company ?? null, request.format, final);
  const outputIsDir =
    request.output !== undefined &&
    (/[\\/]$/.test(request.output) ||
      (existsSync(request.output) && statSync(request.output).isDirectory()));
  if (request.output && !outputIsDir) {
    file = resolve(request.output);
    mkdirSync(dirname(file), { recursive: true });
  } else {
    if (request.output) {
      file = join(resolve(request.output), name);
      mkdirSync(dirname(file), { recursive: true });
    } else {
      ensurePrivateDir(paths.documents);
      file = join(paths.documents, name);
    }
    if (existsSync(file)) {
      const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');
      file = file.replace(/(\.\w+)$/, `-${stamp}$1`);
    }
  }
  writeFileSync(file, bytes, { mode: 0o600, flag: 'wx' });
  makePrivateFile(file);
  workspace.recordExport(version.id, {
    format: request.format,
    file,
    final,
    ...(experimental ? { experimental: true } : {}),
  });
  const git = findEnclosingGitRoot(dirname(file));
  return {
    file,
    bytes: bytes.byteLength,
    final,
    reasons,
    experimental,
    gitWarning: git
      ? `This file is inside the Git working tree ${git}. Do not commit it: it contains personal data.`
      : null,
  };
}
