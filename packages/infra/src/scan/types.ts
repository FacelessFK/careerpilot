import type { ProjectAnalysis } from '@careerpilot/core';

/** Hard limits for one scan. The CLI may lower them, never raise them past the maximums. */
export interface ScanLimits {
  /** Maximum number of files read. */
  maxFiles: number;
  /** Maximum folder depth below the project root. */
  maxDepth: number;
  /** Files larger than this are listed but not read. */
  maxFileBytes: number;
  /** Total bytes read across all files. */
  maxTotalBytes: number;
  /** Maximum directory entries visited, to bound the walk itself. */
  maxEntries: number;
}

export const DEFAULT_SCAN_LIMITS: ScanLimits = {
  maxFiles: 5_000,
  maxDepth: 12,
  maxFileBytes: 512 * 1024,
  maxTotalBytes: 32 * 1024 * 1024,
  maxEntries: 100_000,
};

export const MAX_SCAN_LIMITS: ScanLimits = {
  maxFiles: 20_000,
  maxDepth: 25,
  maxFileBytes: 2 * 1024 * 1024,
  maxTotalBytes: 128 * 1024 * 1024,
  maxEntries: 400_000,
};

export const EXCLUSION_REASONS = {
  secret: 'Secret or credential file',
  secret_content: 'Content looks like a secret (key, token or password)',
  sensitive_directory: 'Credential, key or browser-profile folder',
  vcs: 'Version-control internals (read separately as git metadata)',
  dependency_or_build: 'Dependencies, build output or cache',
  gitignore: 'Ignored by .gitignore',
  careerpilotignore: 'Ignored by .careerpilotignore',
  symlink: 'Symbolic link (never followed)',
  special_file: 'Not a regular file (device, socket or pipe)',
  binary: 'Binary or media file (not read)',
  too_large: 'Larger than the per-file limit (not read)',
  depth_limit: 'Deeper than the folder depth limit',
  file_limit: 'Over the file count limit',
  total_bytes_limit: 'Over the total bytes limit',
  entry_limit: 'Walk stopped at the directory entry limit',
  outside_root: 'Resolves outside the project folder',
  changed: 'Changed or replaced after the preview',
  unreadable: 'Could not be read',
} as const;
export type ExclusionReason = keyof typeof EXCLUSION_REASONS;

export type FileCategory = 'source' | 'test' | 'config' | 'docs' | 'other';

export interface IncludedFile {
  path: string;
  size: number;
  category: FileCategory;
}

export interface ExcludedEntry {
  path: string;
  kind: 'file' | 'directory' | 'other';
  reason: ExclusionReason;
}

export interface ScanPreview {
  rootPath: string;
  rootRealPath: string;
  limits: ScanLimits;
  included: IncludedFile[];
  excluded: ExcludedEntry[];
  totals: {
    includedFiles: number;
    includedBytes: number;
    excludedEntries: number;
    byReason: Partial<Record<ExclusionReason, number>>;
    byCategory: Partial<Record<FileCategory, number>>;
  };
  /** True when a limit stopped the walk or excluded files. */
  truncated: boolean;
  /** .gitignore and .careerpilotignore files that were read to build the preview. */
  ignoreFilesRead: string[];
  hasGitDirectory: boolean;
  /** Hash of the included file list; the scan reads exactly this list. */
  previewHash: string;
}

export interface ScanConsent {
  method: 'interactive' | 'confirm_flag';
  at: string;
  /** Hash of the preview the user agreed to. */
  previewHash: string;
}

export interface ScanReport {
  included: IncludedFile[];
  excluded: ExcludedEntry[];
  /** Files in the preview that could not be read during the scan, with reasons. */
  skippedDuringScan: ExcludedEntry[];
  ignoreFilesRead: string[];
  truncated: boolean;
}

export interface ProjectScanRecord {
  id: string;
  projectId: string;
  status: 'completed' | 'failed';
  consent: ScanConsent;
  limits: ScanLimits;
  rootRealPath: string;
  previewHash: string;
  includedCount: number;
  excludedCount: number;
  bytesRead: number;
  report: ScanReport;
  analysis: ProjectAnalysis | null;
  error: string | null;
  startedAt: string;
  finishedAt: string;
  createdAt: string;
  updatedAt: string;
}
