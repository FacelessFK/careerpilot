import type { ConfidenceLevel, EvidenceBasis } from '../evidence/model.js';

/**
 * Pure project analysis. The infra scanner reads files safely and passes their text here; this
 * module never touches the filesystem. All file contents are untrusted data: they are parsed,
 * never executed or followed as instructions.
 */
export interface ScannedFile {
  /** Path relative to the project root, with forward slashes. */
  path: string;
  size: number;
  /** Text content, or null when the file was listed but not read (binary or over a limit). */
  content: string | null;
}

export interface GitSummary {
  available: boolean;
  /** Why git metadata is missing or partial. */
  note: string | null;
  branch: string | null;
  headCommit: string | null;
  commitsCounted: number;
  /** True when the walk stopped at the commit limit. */
  truncated: boolean;
  firstCommitAt: string | null;
  lastCommitAt: string | null;
  authorCount: number;
  /** Commits whose author email matches one of the user's identities. */
  userCommits: number;
  userFirstCommitAt: string | null;
  userLastCommitAt: string | null;
  /** Remote URLs with credentials, query strings and fragments removed. */
  remotes: { name: string; url: string }[];
}

export const FINDING_CATEGORIES = [
  'language',
  'framework',
  'library',
  'database',
  'messaging',
  'infrastructure',
  'cloud',
  'testing',
  'ci_cd',
  'deployment',
  'architecture',
  'api',
  'functionality',
  'contribution',
] as const;
export type FindingCategory = (typeof FINDING_CATEGORIES)[number];

export interface FindingEvidence {
  path: string;
  line: number | null;
  excerpt: string | null;
  reference: string | null;
}

export interface Finding {
  /** Stable key, for example "tech:react" or "practice:ci". */
  key: string;
  category: FindingCategory;
  name: string;
  /** Catalog skill id or custom:<slug>, when the finding is a skill. */
  skillId: string | null;
  basis: EvidenceBasis;
  confidence: ConfidenceLevel;
  /** One sentence explaining exactly what was seen. */
  summary: string;
  evidence: FindingEvidence[];
}

export interface DeclaredDependency {
  ecosystem: Ecosystem;
  name: string;
  version: string | null;
  path: string;
  line: number | null;
  dev: boolean;
}

export type Ecosystem =
  'npm' | 'pypi' | 'go' | 'cargo' | 'maven' | 'gradle' | 'composer' | 'rubygems' | 'nuget' | 'pub';

export interface LanguageStat {
  language: string;
  skillId: string | null;
  files: number;
  bytes: number;
  /** Share of code bytes, 0..1. */
  share: number;
}

export interface ProjectAnalysis {
  languages: LanguageStat[];
  dependencies: DeclaredDependency[];
  dependencyCounts: { ecosystem: Ecosystem; runtime: number; dev: number }[];
  findings: Finding[];
  /** Technologies named only in documentation, with no code or configuration evidence. */
  mentionsWithoutEvidence: { name: string; path: string }[];
  git: GitSummary | null;
  warnings: string[];
}
