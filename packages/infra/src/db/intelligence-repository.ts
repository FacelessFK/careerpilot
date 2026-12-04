import type { ProjectAnalysis } from '@careerpilot/core';
import type { ProjectScanRecord, ScanConsent, ScanLimits, ScanReport } from '../scan/types.js';
import type { SqlDriver, SqlRow } from './driver.js';

export interface ResumeImportRecord {
  id: string;
  fileName: string;
  format: 'markdown' | 'text' | 'docx' | 'pdf';
  sizeBytes: number;
  sha256: string;
  locale: 'en' | 'fa' | null;
  quality: 'ok' | 'partial' | 'unreadable';
  pageCount: number | null;
  extractedText: string;
  warnings: string[];
  createdAt: string;
  updatedAt: string;
}

function scanFromRow(r: SqlRow): ProjectScanRecord {
  return {
    id: String(r['id']),
    projectId: String(r['project_id']),
    status: String(r['status']) as ProjectScanRecord['status'],
    consent: JSON.parse(String(r['consent'])) as ScanConsent,
    limits: JSON.parse(String(r['limits'])) as ScanLimits,
    rootRealPath: String(r['root_real_path']),
    previewHash: String(r['preview_hash']),
    includedCount: Number(r['included_count']),
    excludedCount: Number(r['excluded_count']),
    bytesRead: Number(r['bytes_read']),
    report: JSON.parse(String(r['report'])) as ScanReport,
    analysis: r['analysis'] ? (JSON.parse(String(r['analysis'])) as ProjectAnalysis) : null,
    error: r['error'] === null || r['error'] === undefined ? null : String(r['error']),
    startedAt: String(r['started_at']),
    finishedAt: String(r['finished_at']),
    createdAt: String(r['created_at']),
    updatedAt: String(r['updated_at']),
  };
}

export class ScanRepository {
  constructor(private readonly db: SqlDriver) {}

  insert(s: ProjectScanRecord): void {
    this.db.run(
      `INSERT INTO project_scans (id, project_id, status, consent, limits, root_real_path, preview_hash, included_count, excluded_count, bytes_read, report, analysis, error, started_at, finished_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      s.id,
      s.projectId,
      s.status,
      JSON.stringify(s.consent),
      JSON.stringify(s.limits),
      s.rootRealPath,
      s.previewHash,
      s.includedCount,
      s.excludedCount,
      s.bytesRead,
      JSON.stringify(s.report),
      s.analysis ? JSON.stringify(s.analysis) : null,
      s.error,
      s.startedAt,
      s.finishedAt,
      s.createdAt,
      s.updatedAt,
    );
  }

  get(id: string): ProjectScanRecord | undefined {
    const r = this.db.get('SELECT * FROM project_scans WHERE id = ?', id);
    return r ? scanFromRow(r) : undefined;
  }

  latest(projectId: string, completedOnly = true): ProjectScanRecord | undefined {
    const r = this.db.get(
      `SELECT * FROM project_scans WHERE project_id = ? ${completedOnly ? "AND status = 'completed'" : ''} ORDER BY finished_at DESC, rowid DESC LIMIT 1`,
      projectId,
    );
    return r ? scanFromRow(r) : undefined;
  }

  list(projectId?: string): ProjectScanRecord[] {
    const rows = projectId
      ? this.db.all(
          'SELECT * FROM project_scans WHERE project_id = ? ORDER BY finished_at, rowid',
          projectId,
        )
      : this.db.all('SELECT * FROM project_scans ORDER BY finished_at, rowid');
    return rows.map(scanFromRow);
  }
}

function importFromRow(r: SqlRow): ResumeImportRecord {
  return {
    id: String(r['id']),
    fileName: String(r['file_name']),
    format: String(r['format']) as ResumeImportRecord['format'],
    sizeBytes: Number(r['size_bytes']),
    sha256: String(r['sha256']),
    locale: r['locale'] === null ? null : (String(r['locale']) as 'en' | 'fa'),
    quality: String(r['quality']) as ResumeImportRecord['quality'],
    pageCount: r['page_count'] === null ? null : Number(r['page_count']),
    extractedText: String(r['extracted_text']),
    warnings: JSON.parse(String(r['warnings'])) as string[],
    createdAt: String(r['created_at']),
    updatedAt: String(r['updated_at']),
  };
}

export class ResumeImportRepository {
  constructor(private readonly db: SqlDriver) {}

  insert(i: ResumeImportRecord): void {
    this.db.run(
      `INSERT INTO resume_imports (id, file_name, format, size_bytes, sha256, locale, quality, page_count, extracted_text, warnings, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      i.id,
      i.fileName,
      i.format,
      i.sizeBytes,
      i.sha256,
      i.locale,
      i.quality,
      i.pageCount,
      i.extractedText,
      JSON.stringify(i.warnings),
      i.createdAt,
      i.updatedAt,
    );
  }

  get(id: string): ResumeImportRecord | undefined {
    const r = this.db.get('SELECT * FROM resume_imports WHERE id = ?', id);
    return r ? importFromRow(r) : undefined;
  }

  list(): ResumeImportRecord[] {
    return this.db
      .all('SELECT * FROM resume_imports ORDER BY created_at, rowid')
      .map(importFromRow);
  }
}
