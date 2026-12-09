import { CareerPilotError } from '../errors.js';
import type { Clock, EvidenceFilter, EvidenceStore, Hasher, IdGenerator } from '../ports.js';
import { validate } from '../validate.js';
import type {
  ApprovalCheck,
  ConfidenceLevel,
  EvidenceActor,
  EvidenceBasis,
  EvidenceEvent,
  EvidenceItem,
  EvidenceKind,
  EvidenceSource,
  ProfileUpdate,
} from './model.js';
import { CONFIDENCE_LEVELS } from './model.js';
import { evidenceEditSchema, type EvidenceEdit } from './schemas.js';

export interface EvidenceDeps {
  store: EvidenceStore;
  clock: Clock;
  ids: IdGenerator;
  hasher: Hasher;
}

/** A proposal produced by the scanner, the resume importer or a verified host statement. */
export interface EvidenceProposal {
  kind: EvidenceKind;
  skillId: string | null;
  subject: string;
  description: string;
  basis: EvidenceBasis;
  confidence: ConfidenceLevel;
  source: EvidenceSource;
  profileUpdate?: ProfileUpdate | null;
  dedupeKey: string;
}

export interface ProposalResult {
  created: number;
  updated: number;
  unchanged: number;
  /** Items already approved or rejected: a rescan never changes a decided item. */
  keptDecided: number;
  items: EvidenceItem[];
}

export const MAX_EXCERPT_LENGTH = 300;
const MAX_DESCRIPTION = 1000;
const MAX_SUBJECT = 120;

/** Caps an excerpt to MAX_EXCERPT_LENGTH characters and strips control characters. */
export function clipExcerpt(text: string | null | undefined): string | null {
  if (text === null || text === undefined) return null;
  // eslint-disable-next-line no-control-regex
  const clean = text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim();
  if (!clean) return null;
  return clean.length > MAX_EXCERPT_LENGTH ? clean.slice(0, MAX_EXCERPT_LENGTH - 1) + '…' : clean;
}

function confidenceRank(c: ConfidenceLevel): number {
  return CONFIDENCE_LEVELS.indexOf(c);
}

/** Returns the weaker of two confidence levels. */
export function capConfidence(value: ConfidenceLevel, cap: ConfidenceLevel): ConfidenceLevel {
  return confidenceRank(value) > confidenceRank(cap) ? value : cap;
}

/**
 * Skill confidence from approved evidence only:
 * - `verified`: at least one approved observed item with high confidence;
 * - `supported`: approved evidence exists, but only inferences or weaker observations;
 * - `claimed`: only proposed evidence exists (nothing the user approved yet).
 */
export type SkillConfidence = 'verified' | 'supported' | 'claimed';

export interface SkillEvidenceSummary {
  skillId: string;
  subject: string;
  confidence: SkillConfidence;
  approved: number;
  proposed: number;
  rejected: number;
  sources: number;
}

/**
 * The evidence bank. Proposals come from the scanner, the resume importer and AI hosts; only
 * `approve` changes an item to approved, and only the interactive CLI calls it.
 */
export class EvidenceService {
  private readonly store: EvidenceStore;
  private readonly clock: Clock;
  private readonly ids: IdGenerator;
  private readonly hasher: Hasher;

  constructor(deps: EvidenceDeps) {
    this.store = deps.store;
    this.clock = deps.clock;
    this.ids = deps.ids;
    this.hasher = deps.hasher;
  }

  /** Hash of everything the user reviews. Any change to these fields invalidates approval. */
  contentHash(
    item: Pick<
      EvidenceItem,
      | 'kind'
      | 'skillId'
      | 'subject'
      | 'description'
      | 'basis'
      | 'confidence'
      | 'source'
      | 'profileUpdate'
      | 'userNote'
    >,
  ): string {
    return this.hasher.hash(
      canonicalJson({
        kind: item.kind,
        skillId: item.skillId,
        subject: item.subject,
        description: item.description,
        basis: item.basis,
        confidence: item.confidence,
        source: item.source,
        profileUpdate: item.profileUpdate,
        userNote: item.userNote,
      }),
    );
  }

  list(filter: EvidenceFilter = {}): EvidenceItem[] {
    return this.store.items.list(filter);
  }

  get(id: string): EvidenceItem {
    const item = this.store.items.get(id);
    if (!item) throw new CareerPilotError('NOT_FOUND', `No evidence item with id "${id}"`);
    return item;
  }

  history(evidenceId?: string): EvidenceEvent[] {
    return this.store.events.list(evidenceId);
  }

  /**
   * Stores proposals. New items start as `proposed`. A proposed item with the same dedupe key
   * is refreshed; approved and rejected items are never changed by a rescan or re-import.
   */
  propose(proposals: EvidenceProposal[], actor: EvidenceActor): ProposalResult {
    const result: ProposalResult = {
      created: 0,
      updated: 0,
      unchanged: 0,
      keptDecided: 0,
      items: [],
    };
    this.store.transaction(() => {
      for (const proposal of proposals) {
        const now = this.clock.now();
        const draft = this.normalizeProposal(proposal);
        const existing = this.store.items.getByDedupeKey(draft.dedupeKey);
        if (!existing) {
          const item: EvidenceItem = {
            id: this.ids.newId(),
            ...draft,
            status: 'proposed',
            origin: originFor(actor),
            userNote: null,
            edited: false,
            contentHash: '',
            approvedHash: null,
            decidedAt: null,
            createdAt: now,
            updatedAt: now,
          };
          item.contentHash = this.contentHash(item);
          this.store.items.insert(item);
          this.log(item, 'proposed', actor, {});
          result.created++;
          result.items.push(item);
          continue;
        }
        if (existing.status !== 'proposed') {
          result.keptDecided++;
          result.items.push(existing);
          continue;
        }
        if (existing.edited) {
          // The user's edits win over a fresh machine proposal.
          result.unchanged++;
          result.items.push(existing);
          continue;
        }
        const next: EvidenceItem = { ...existing, ...draft, updatedAt: now };
        next.contentHash = this.contentHash(next);
        if (next.contentHash === existing.contentHash) {
          result.unchanged++;
          result.items.push(existing);
          continue;
        }
        this.store.items.update(next);
        this.log(next, 'updated', actor, { previousHash: existing.contentHash });
        result.updated++;
        result.items.push(next);
      }
    });
    return result;
  }

  /**
   * The user edits an item in the interactive CLI. Any edit returns the item to `proposed`, so
   * an approval never covers content the user has not seen.
   */
  edit(id: string, input: EvidenceEdit): EvidenceItem {
    const patch = validate(evidenceEditSchema, input);
    return this.store.transaction(() => {
      const item = this.get(id);
      const next: EvidenceItem = {
        ...item,
        subject: patch.subject ?? item.subject,
        description: patch.description ?? item.description,
        confidence: patch.confidence ?? item.confidence,
        userNote: patch.userNote === undefined ? item.userNote : patch.userNote,
        profileUpdate:
          patch.profileUpdate === undefined
            ? item.profileUpdate
            : mergeProfileUpdate(item.profileUpdate, patch.profileUpdate),
        status: 'proposed',
        approvedHash: null,
        decidedAt: null,
        edited: true,
        updatedAt: this.clock.now(),
      };
      next.contentHash = this.contentHash(next);
      if (next.contentHash === item.contentHash && item.status === 'proposed') return item;
      this.store.items.update(next);
      this.log(next, 'edited', 'user_cli', {
        previousStatus: item.status,
        previousHash: item.contentHash,
        before: reviewable(item),
        after: reviewable(next),
      });
      return next;
    });
  }

  /**
   * Approves an item. Called only by the interactive `careerpilot review` command, never by an
   * MCP tool. `shownHash` must equal the item's current content hash, so the approval covers
   * exactly what the user saw. Unsupported items need the user's own justification note.
   */
  approve(id: string, shownHash: string, check: ApprovalCheck): EvidenceItem {
    return this.store.transaction(() => {
      const item = this.get(id);
      if (item.status !== 'proposed') {
        throw new CareerPilotError('INVALID_STATE', `Item is already ${item.status}`);
      }
      if (item.contentHash !== shownHash) {
        throw new CareerPilotError(
          'CONFLICT',
          'This item changed after it was shown. Review it again before approving.',
        );
      }
      if (!check.stdinIsTty || !check.stdoutIsTty || !check.codeConfirmed) {
        throw new CareerPilotError(
          'NOT_INTERACTIVE',
          'Approval needs an interactive terminal and the typed confirmation code.',
        );
      }
      if (check.hostMarkers.length > 0) {
        throw new CareerPilotError(
          'NOT_INTERACTIVE',
          'Approval is refused inside an AI agent session. Run careerpilot review in your own terminal.',
        );
      }
      if (item.basis === 'unsupported' && !item.userNote) {
        throw new CareerPilotError(
          'VALIDATION',
          'This item has no verifiable source. Add your own note explaining how you can back it up before approving.',
        );
      }
      const now = this.clock.now();
      const next: EvidenceItem = {
        ...item,
        status: 'approved',
        approvedHash: item.contentHash,
        decidedAt: now,
        updatedAt: now,
      };
      this.store.items.update(next);
      this.log(next, 'approved', 'user_cli', { check, basis: item.basis });
      return next;
    });
  }

  reject(id: string, reason: string | null = null): EvidenceItem {
    return this.store.transaction(() => {
      const item = this.get(id);
      if (item.status === 'rejected') return item;
      const now = this.clock.now();
      const next: EvidenceItem = {
        ...item,
        status: 'rejected',
        approvedHash: null,
        decidedAt: now,
        updatedAt: now,
      };
      this.store.items.update(next);
      this.log(next, 'rejected', 'user_cli', {
        previousStatus: item.status,
        reason: reason?.slice(0, 500) ?? null,
      });
      return next;
    });
  }

  /** Returns an approved or rejected item to the review queue. */
  reopen(id: string): EvidenceItem {
    return this.store.transaction(() => {
      const item = this.get(id);
      if (item.status === 'proposed') return item;
      const now = this.clock.now();
      const next: EvidenceItem = {
        ...item,
        status: 'proposed',
        approvedHash: null,
        decidedAt: null,
        updatedAt: now,
      };
      this.store.items.update(next);
      this.log(next, 'reopened', 'user_cli', { previousStatus: item.status });
      return next;
    });
  }

  /** Records that an approved profile update was applied to the profile. */
  recordApplied(id: string, details: Record<string, unknown>): void {
    const item = this.get(id);
    if (item.status !== 'approved' || item.approvedHash !== item.contentHash) {
      throw new CareerPilotError('INVALID_STATE', 'Only approved, unchanged items can be applied');
    }
    this.log(item, 'applied', 'user_cli', details);
  }

  /** Per-skill summary. Confidence counts approved evidence only. */
  /**
   * Per-skill evidence strength. `include` limits which items count, for example to leave out
   * items from projects the user has not shared with AI hosts.
   */
  skillSummary(include: (item: EvidenceItem) => boolean = () => true): SkillEvidenceSummary[] {
    const bySkill = new Map<string, EvidenceItem[]>();
    for (const item of this.store.items.list({ kind: 'skill' })) {
      if (!item.skillId || !include(item)) continue;
      const list = bySkill.get(item.skillId) ?? [];
      list.push(item);
      bySkill.set(item.skillId, list);
    }
    const out: SkillEvidenceSummary[] = [];
    for (const [skillId, items] of bySkill) {
      const approved = items.filter(
        (i) => i.status === 'approved' && i.approvedHash === i.contentHash,
      );
      const confidence: SkillConfidence = approved.some(
        (i) => i.basis === 'observed' && i.confidence === 'high',
      )
        ? 'verified'
        : approved.length > 0
          ? 'supported'
          : 'claimed';
      const sources = new Set(
        items.map((i) => i.source.projectId ?? i.source.importId ?? i.source.type),
      );
      out.push({
        skillId,
        subject: (approved[0] ?? items[0])?.subject ?? skillId,
        confidence,
        approved: approved.length,
        proposed: items.filter((i) => i.status === 'proposed').length,
        rejected: items.filter((i) => i.status === 'rejected').length,
        sources: sources.size,
      });
    }
    const rank: Record<SkillConfidence, number> = { verified: 0, supported: 1, claimed: 2 };
    return out.sort(
      (a, b) =>
        rank[a.confidence] - rank[b.confidence] ||
        b.approved - a.approved ||
        a.subject.localeCompare(b.subject),
    );
  }

  private normalizeProposal(
    p: EvidenceProposal,
  ): Pick<
    EvidenceItem,
    | 'kind'
    | 'skillId'
    | 'subject'
    | 'description'
    | 'basis'
    | 'confidence'
    | 'source'
    | 'profileUpdate'
    | 'dedupeKey'
  > {
    const subject = p.subject.trim().slice(0, MAX_SUBJECT);
    const description = p.description.trim().slice(0, MAX_DESCRIPTION);
    if (!subject || !description || !p.dedupeKey) {
      throw new CareerPilotError('VALIDATION', 'Evidence needs a subject, description and key');
    }
    return {
      kind: p.kind,
      skillId: p.skillId,
      subject,
      description,
      basis: p.basis,
      confidence: p.confidence,
      source: { ...p.source, excerpt: clipExcerpt(p.source.excerpt) },
      profileUpdate: p.profileUpdate ?? null,
      dedupeKey: p.dedupeKey.slice(0, 400),
    };
  }

  private log(
    item: EvidenceItem,
    action: EvidenceEvent['action'],
    actor: EvidenceActor,
    details: Record<string, unknown>,
  ): void {
    this.store.events.append({
      id: this.ids.newId(),
      evidenceId: item.id,
      action,
      actor,
      at: this.clock.now(),
      contentHash: item.contentHash,
      details,
    });
  }
}

function originFor(actor: EvidenceActor): EvidenceItem['origin'] {
  switch (actor) {
    case 'scanner':
      return 'scanner';
    case 'resume_import':
      return 'resume_import';
    case 'host':
      return 'host';
    case 'user_cli':
      return 'user';
  }
}

function reviewable(item: EvidenceItem): Record<string, unknown> {
  return {
    subject: item.subject,
    description: item.description,
    confidence: item.confidence,
    userNote: item.userNote,
    profileUpdate: item.profileUpdate,
  };
}

function mergeProfileUpdate(
  current: ProfileUpdate | null,
  patch: Record<string, unknown>,
): ProfileUpdate {
  if (!current) {
    throw new CareerPilotError('VALIDATION', 'This item has no profile update to edit');
  }
  const merged = { ...current } as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch)) {
    if (key === 'target') continue;
    if (!(key in current) && current.target !== 'contact') {
      throw new CareerPilotError('VALIDATION', `Unknown field for ${current.target}: ${key}`);
    }
    merged[key] = value;
  }
  return merged as ProfileUpdate;
}

/** JSON with sorted keys, so equal content always hashes the same. */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeys);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((k) => [k, sortKeys((value as Record<string, unknown>)[k])]),
    );
  }
  return value === undefined ? null : value;
}
