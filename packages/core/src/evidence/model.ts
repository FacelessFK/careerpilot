import type { Timestamps } from '../model.js';

/**
 * Evidence bank model.
 *
 * Every evidence item says what it supports (a skill, a practice, a piece of functionality or
 * a profile update), where it came from (a file, git metadata, an imported resume or an AI
 * host statement) and how strong it is:
 * - basis: `observed` (directly seen in the source), `inferred` (a reasonable technical
 *   inference from what was seen) or `unsupported` (no verifiable source).
 * - confidence: high, medium or low.
 * - status: `proposed`, `approved` or `rejected`. Only the user approves, in the interactive
 *   CLI. Nothing becomes approved automatically, and an inference never turns into an
 *   approved claim without the user's explicit decision.
 */
export const EVIDENCE_KINDS = [
  'skill',
  'practice',
  'architecture',
  'functionality',
  'profile',
] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

export const EVIDENCE_BASES = ['observed', 'inferred', 'unsupported'] as const;
export type EvidenceBasis = (typeof EVIDENCE_BASES)[number];

export const CONFIDENCE_LEVELS = ['high', 'medium', 'low'] as const;
export type ConfidenceLevel = (typeof CONFIDENCE_LEVELS)[number];

export const EVIDENCE_STATUSES = ['proposed', 'approved', 'rejected'] as const;
export type EvidenceStatus = (typeof EVIDENCE_STATUSES)[number];

/** Who created the item. */
export const EVIDENCE_ORIGINS = ['scanner', 'resume_import', 'host', 'user'] as const;
export type EvidenceOrigin = (typeof EVIDENCE_ORIGINS)[number];

export const SOURCE_TYPES = ['project_file', 'git_metadata', 'resume', 'host_statement'] as const;
export type SourceType = (typeof SOURCE_TYPES)[number];

export interface EvidenceSource {
  type: SourceType;
  projectId: string | null;
  scanId: string | null;
  importId: string | null;
  /** Path relative to the project root (forward slashes), or the resume file name. */
  path: string | null;
  /** 1-based line number in the source, when known. */
  line: number | null;
  /** Short verbatim excerpt (at most 300 characters). Untrusted text. */
  excerpt: string | null;
  /** Structured pointer, for example "package.json#dependencies.react". */
  reference: string | null;
}

export type ProfileUpdate =
  | {
      target: 'contact';
      fullName?: string;
      email?: string;
      phone?: string;
      links?: { label: string; url: string }[];
    }
  | {
      target: 'experience';
      employerName: string;
      title: string;
      startDate: string | null;
      endDate: string | null;
      current: boolean;
      /** The date text exactly as written in the source, for the user to check. */
      dateText: string | null;
    }
  | {
      target: 'education';
      institution: string;
      degree: string | null;
      fieldOfStudy: string | null;
      startDate: string | null;
      endDate: string | null;
      dateText: string | null;
    }
  | { target: 'language'; languageCode: string; proficiency: string | null };

export interface EvidenceItem extends Timestamps {
  id: string;
  kind: EvidenceKind;
  /** Canonical skill id (catalog id or custom:<slug>) for skill evidence; null otherwise. */
  skillId: string | null;
  /** Short display name, for example "React" or "Automated testing". */
  subject: string;
  description: string;
  basis: EvidenceBasis;
  confidence: ConfidenceLevel;
  status: EvidenceStatus;
  origin: EvidenceOrigin;
  source: EvidenceSource;
  /** Proposed profile change for kind=profile. */
  profileUpdate: ProfileUpdate | null;
  /** The user's own note or justification. */
  userNote: string | null;
  /** True once the user edited the item. */
  edited: boolean;
  /** Stable key so rescans and re-imports update an item instead of duplicating it. */
  dedupeKey: string;
  /** Hash of the reviewable content. Approval binds to this hash. */
  contentHash: string;
  /** Content hash at approval time; null unless approved. */
  approvedHash: string | null;
  decidedAt: string | null;
}

export const EVIDENCE_ACTIONS = [
  'proposed',
  'updated',
  'edited',
  'approved',
  'rejected',
  'reopened',
  'applied',
] as const;
export type EvidenceAction = (typeof EVIDENCE_ACTIONS)[number];

export const EVIDENCE_ACTORS = ['scanner', 'resume_import', 'host', 'user_cli'] as const;
export type EvidenceActor = (typeof EVIDENCE_ACTORS)[number];

/** Append-only audit record. */
export interface EvidenceEvent {
  id: string;
  evidenceId: string;
  action: EvidenceAction;
  actor: EvidenceActor;
  at: string;
  contentHash: string;
  details: Record<string, unknown>;
}

/** What the interactive CLI observed when the user approved. Stored in the audit trail. */
export interface ApprovalCheck {
  stdinIsTty: boolean;
  stdoutIsTty: boolean;
  /** AI host environment markers found (approval is refused when any is present). */
  hostMarkers: string[];
  /** True when the user typed the random code shown on screen. */
  codeConfirmed: boolean;
}
