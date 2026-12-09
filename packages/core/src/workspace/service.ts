import { CareerPilotError } from '../errors.js';
import type { ApprovalCheck, EvidenceItem } from '../evidence/model.js';
import { canonicalJson, type EvidenceService } from '../evidence/service.js';
import { otherLocales, type Locale } from '../i18n.js';
import type { Timestamps } from '../model.js';
import type { Clock, Hasher, IdGenerator } from '../ports.js';
import type { ProfileService } from '../profile-service.js';
import {
  checkProfileLanguages,
  compareCounterparts,
  mergeReports,
  report,
  validateDocument,
  type CheckIssue,
  type CheckReport,
} from './checks.js';
import { compareDocumentVersions, type VersionComparison } from './diff.js';
import { hostFactSet } from './host.js';
import { referencedFacts, type WorkspaceContent } from './document.js';
import { buildFacts, changedFacts, factSnapshot, type FactSet } from './facts.js';
import {
  analyzeJob,
  candidateSkillStrengths,
  cleanJobText,
  matchJob,
  type JobMatch,
  type JobPosting,
  type JobSource,
} from './jobs.js';
import { buildMasterResume } from './master.js';
import {
  coverLetterFromHost,
  resumeFromHostDraft,
  summarizeChanges,
  tailorResume,
  templateCoverLetter,
  type ChangeSummary,
  type HostCoverLetter,
  type HostResumeDraft,
} from './tailor.js';

export const DOCUMENT_KINDS = ['resume', 'cover_letter'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];
export const DOCUMENT_PURPOSES = ['master', 'tailored'] as const;
export type DocumentPurpose = (typeof DOCUMENT_PURPOSES)[number];
export const VERSION_STATUSES = ['draft', 'approved', 'rejected'] as const;
export type VersionStatus = (typeof VERSION_STATUSES)[number];
export const VERSION_ORIGINS = ['user', 'host'] as const;
export type VersionOrigin = (typeof VERSION_ORIGINS)[number];
export const VERSION_ACTIONS = ['created', 'approved', 'rejected', 'reopened', 'exported'] as const;
export type VersionAction = (typeof VERSION_ACTIONS)[number];
export type VersionActor = 'user_cli' | 'host';

/** One resume or cover letter line of work: a kind, a purpose, a language and maybe a job. */
export interface WorkspaceDocument extends Timestamps {
  id: string;
  kind: DocumentKind;
  purpose: DocumentPurpose;
  locale: Locale;
  jobId: string | null;
}

/** An immutable version. Only status fields change after it is created. */
export interface DocumentVersion extends Timestamps {
  id: string;
  documentId: string;
  number: number;
  status: VersionStatus;
  origin: VersionOrigin;
  content: WorkspaceContent;
  contentHash: string;
  /** Hash of every cited fact when the version was made. */
  factsSnapshot: Record<string, string>;
  changeSummary: ChangeSummary | null;
  /** Checks at creation time; `check()` re-runs them against the current profile. */
  checks: CheckReport;
  approvedHash: string | null;
  decidedAt: string | null;
}

export interface VersionEvent {
  id: string;
  versionId: string;
  action: VersionAction;
  actor: VersionActor;
  at: string;
  contentHash: string;
  details: Record<string, unknown>;
}

export interface WorkspaceStore {
  transaction<T>(fn: () => T): T;
  jobs: {
    list(): JobPosting[];
    get(id: string): JobPosting | undefined;
    getByHash(textHash: string): JobPosting | undefined;
    insert(job: JobPosting): void;
    update(job: JobPosting): void;
  };
  documents: {
    list(): WorkspaceDocument[];
    get(id: string): WorkspaceDocument | undefined;
    insert(doc: WorkspaceDocument): void;
    touch(id: string, at: string): void;
  };
  versions: {
    list(documentId?: string): DocumentVersion[];
    get(id: string): DocumentVersion | undefined;
    insert(version: DocumentVersion): void;
    setStatus(
      id: string,
      status: VersionStatus,
      approvedHash: string | null,
      decidedAt: string | null,
      updatedAt: string,
    ): void;
  };
  /** Append-only. */
  events: {
    append(event: VersionEvent): void;
    list(versionId?: string): VersionEvent[];
  };
}

export interface WorkspaceDeps {
  store: WorkspaceStore;
  clock: Clock;
  ids: IdGenerator;
  hasher: Hasher;
  profile: ProfileService;
  evidence: EvidenceService;
}

export interface JobInput {
  text: string;
  source: JobSource;
  sourceUrl?: string | null;
  retrievedAt?: string | null;
  title?: string | null;
  company?: string | null;
}

export interface SaveResult {
  version: DocumentVersion | null;
  /** False when nothing new was stored because the latest version has the same content. */
  created: boolean;
  report: CheckReport;
}

/** At most this many AI host drafts may wait for review, so a host cannot flood the queue. */
export const MAX_PENDING_HOST_DRAFTS = 50;
export const MAX_HOST_JOBS = 200;

export interface ExportState {
  final: boolean;
  reasons: string[];
}

/**
 * The resume workspace: jobs, documents, immutable versions and their review. Only `approve`,
 * `reject` and `reopen` change a version's status, and only the interactive CLI calls them.
 */
export class WorkspaceService {
  private readonly store: WorkspaceStore;
  private readonly clock: Clock;
  private readonly ids: IdGenerator;
  private readonly hasher: Hasher;
  private readonly profile: ProfileService;
  private readonly evidence: EvidenceService;

  constructor(deps: WorkspaceDeps) {
    this.store = deps.store;
    this.clock = deps.clock;
    this.ids = deps.ids;
    this.hasher = deps.hasher;
    this.profile = deps.profile;
    this.evidence = deps.evidence;
  }

  facts(): FactSet {
    return buildFacts({
      profile: this.profile,
      evidence: this.evidence.list({ status: 'approved' }),
      projects: this.profile.listProjectFolders(),
      hash: (t) => this.hasher.hash(t),
    });
  }

  /** Cross-language report for the whole master profile. */
  profileLanguageReport(): CheckReport {
    return checkProfileLanguages(this.facts(), this.profile.getPreferences().resumeLocales);
  }

  // ---- jobs ----------------------------------------------------------------------------------

  addJob(input: JobInput): { job: JobPosting; created: boolean } {
    const text = cleanJobText(input.text);
    const textHash = this.hasher.hash(text);
    return this.store.transaction(() => {
      const existing = this.store.jobs.getByHash(textHash);
      if (existing) return { job: existing, created: false };
      if (input.source === 'host') {
        const fromHost = this.store.jobs.list().filter((j) => j.source === 'host' && !j.archived);
        if (fromHost.length >= MAX_HOST_JOBS) {
          throw new CareerPilotError(
            'CONFLICT',
            `There are already ${fromHost.length} jobs added by AI hosts. Archive some first.`,
          );
        }
      }
      const analysis = analyzeJob(text, this.facts().customSkills);
      const now = this.clock.now();
      const clip = (v: string | null | undefined, max: number) => {
        const t = v?.trim();
        return t ? t.slice(0, max) : null;
      };
      const job: JobPosting = {
        id: this.ids.newId(),
        source: input.source,
        sourceUrl: clip(input.sourceUrl, 2000),
        retrievedAt: input.retrievedAt ?? null,
        title: clip(input.title, 200) ?? analysis.titleGuess,
        company: clip(input.company, 200),
        locale: analysis.locale,
        text,
        textHash,
        analysis,
        archived: false,
        createdAt: now,
        updatedAt: now,
      };
      this.store.jobs.insert(job);
      return { job, created: true };
    });
  }

  listJobs(includeArchived = false): JobPosting[] {
    return this.store.jobs.list().filter((j) => includeArchived || !j.archived);
  }

  getJob(id: string): JobPosting {
    const job = this.store.jobs.get(id);
    if (!job) throw new CareerPilotError('NOT_FOUND', `No job with id "${id}"`);
    return job;
  }

  updateJob(
    id: string,
    patch: { title?: string | null; company?: string | null; archived?: boolean },
  ): JobPosting {
    return this.store.transaction(() => {
      const job = this.getJob(id);
      const next: JobPosting = {
        ...job,
        ...(patch.title !== undefined ? { title: patch.title?.trim().slice(0, 200) || null } : {}),
        ...(patch.company !== undefined
          ? { company: patch.company?.trim().slice(0, 200) || null }
          : {}),
        ...(patch.archived !== undefined ? { archived: patch.archived } : {}),
        updatedAt: this.clock.now(),
      };
      this.store.jobs.update(next);
      return next;
    });
  }

  /** Re-runs the analysis (for example after adding custom skills). */
  reanalyzeJob(id: string): JobPosting {
    return this.store.transaction(() => {
      const job = this.getJob(id);
      const next = {
        ...job,
        analysis: analyzeJob(job.text, this.facts().customSkills),
        updatedAt: this.clock.now(),
      };
      this.store.jobs.update(next);
      return next;
    });
  }

  /**
   * Skill fit for a job. With `hostOnly`, evidence from projects the user has not shared with AI
   * hosts does not count, so a result given to a host reveals nothing about those projects.
   */
  matchJob(job: JobPosting, opts: { hostOnly?: boolean } = {}): JobMatch {
    const shared = new Set(
      this.profile
        .listProjectFolders()
        .filter((p) => p.aiSharing !== 'none')
        .map((p) => p.id),
    );
    const strengths = candidateSkillStrengths(
      this.evidence.skillSummary((item) => !opts.hostOnly || evidenceVisibleToHost(item, shared)),
      this.profile.listSkills().map((s) => s.skillId),
    );
    return matchJob(job.analysis, strengths);
  }

  // ---- documents and versions ---------------------------------------------------------------

  listDocuments(): WorkspaceDocument[] {
    return this.store.documents.list();
  }

  getDocument(id: string): WorkspaceDocument {
    const d = this.store.documents.get(id);
    if (!d) throw new CareerPilotError('NOT_FOUND', `No document with id "${id}"`);
    return d;
  }

  listVersions(documentId?: string): DocumentVersion[] {
    return this.store.versions.list(documentId);
  }

  getVersion(id: string): DocumentVersion {
    const v = this.store.versions.get(id);
    if (!v) throw new CareerPilotError('NOT_FOUND', `No version with id "${id}"`);
    return v;
  }

  history(versionId?: string): VersionEvent[] {
    return this.store.events.list(versionId);
  }

  /** Saves the master resume in one language, built from the profile. */
  createMaster(locale: Locale): SaveResult {
    const set = this.facts();
    const doc = buildMasterResume(set, locale);
    if (!doc)
      throw new CareerPilotError(
        'INVALID_STATE',
        'Create your profile first (careerpilot profile set --name ...).',
      );
    return this.storeVersion({ kind: 'resume', purpose: 'master', locale, jobId: null }, doc, set, {
      origin: 'user',
      changeSummary: null,
      host: false,
    });
  }

  /** Deterministic tailored resume (no AI): the master's facts reordered for the job. */
  tailor(jobId: string, locale: Locale): SaveResult {
    const job = this.getJob(jobId);
    const set = this.facts();
    const doc = tailorResume(set, locale, job);
    const master = buildMasterResume(set, locale);
    const summary = master ? summarizeChanges(master, doc, set, job.analysis, null) : null;
    return this.storeVersion(
      { kind: 'resume', purpose: 'tailored', locale, jobId: job.id },
      doc,
      set,
      { origin: 'user', changeSummary: summary, host: false, job },
    );
  }

  /** Deterministic cover letter (no AI) from the job's title, company and verbatim facts. */
  coverLetter(jobId: string, locale: Locale): SaveResult {
    const job = this.getJob(jobId);
    const set = this.facts();
    const doc = templateCoverLetter(set, locale, job);
    return this.storeVersion(
      { kind: 'cover_letter', purpose: 'tailored', locale, jobId: job.id },
      doc,
      set,
      { origin: 'user', changeSummary: null, host: false, job },
    );
  }

  /** A resume drafted by an AI host. Refused (not stored) when any check fails with an error. */
  saveHostResume(
    jobId: string | null,
    locale: Locale,
    draft: HostResumeDraft,
    notes: string | null,
  ): SaveResult {
    this.assertHostCapacity();
    const job = jobId ? this.getJob(jobId) : null;
    const set = this.facts();
    const doc = resumeFromHostDraft(draft, set, locale);
    // Compared with the master the host can see, so the summary names nothing from unshared
    // projects (a host reads it back with get_resume_version).
    const visible = hostFactSet(set);
    const master = buildMasterResume(visible, locale);
    const summary = master
      ? summarizeChanges(
          master,
          doc,
          visible,
          job?.analysis ?? null,
          notes?.trim().slice(0, 2000) || null,
        )
      : null;
    return this.storeVersion(
      { kind: 'resume', purpose: job ? 'tailored' : 'master', locale, jobId: job?.id ?? null },
      doc,
      set,
      { origin: 'host', changeSummary: summary, host: true, job },
    );
  }

  saveHostCoverLetter(
    jobId: string,
    locale: Locale,
    input: HostCoverLetter,
    notes: string | null,
  ): SaveResult {
    this.assertHostCapacity();
    const job = this.getJob(jobId);
    const set = this.facts();
    const doc = coverLetterFromHost(input, set, locale, job);
    const summary: ChangeSummary = {
      emphasized: [],
      modified: [],
      added: [],
      omitted: [],
      requirements: null,
      hostNotes: notes?.trim().slice(0, 2000) || null,
    };
    return this.storeVersion(
      { kind: 'cover_letter', purpose: 'tailored', locale, jobId: job.id },
      doc,
      set,
      { origin: 'host', changeSummary: summary, host: true, job },
    );
  }

  private assertHostCapacity(): void {
    const pending = this.store.versions
      .list()
      .filter((v) => v.origin === 'host' && v.status === 'draft').length;
    if (pending >= MAX_PENDING_HOST_DRAFTS) {
      throw new CareerPilotError(
        'CONFLICT',
        `There are already ${pending} AI drafts waiting. Ask the user to review them with "careerpilot resume review" first.`,
      );
    }
  }

  private findDocument(key: Omit<WorkspaceDocument, 'id' | 'createdAt' | 'updatedAt'>) {
    return this.store.documents
      .list()
      .find(
        (d) =>
          d.kind === key.kind &&
          d.purpose === key.purpose &&
          d.locale === key.locale &&
          d.jobId === key.jobId,
      );
  }

  private versionHash(doc: WorkspaceDocument, content: WorkspaceContent): string {
    return this.hasher.hash(
      canonicalJson({
        kind: doc.kind,
        purpose: doc.purpose,
        locale: doc.locale,
        jobId: doc.jobId,
        content,
      }),
    );
  }

  private storeVersion(
    key: Omit<WorkspaceDocument, 'id' | 'createdAt' | 'updatedAt'>,
    content: WorkspaceContent,
    set: FactSet,
    opts: {
      origin: VersionOrigin;
      changeSummary: ChangeSummary | null;
      host: boolean;
      job?: JobPosting | null;
    },
  ): SaveResult {
    const checks = validateDocument(content, set, {
      host: opts.host,
      job: opts.job ? { id: opts.job.id, text: opts.job.text } : null,
    });
    if (opts.host && checks.errors > 0) return { version: null, created: false, report: checks };
    return this.store.transaction(() => {
      const now = this.clock.now();
      let doc = this.findDocument(key);
      if (!doc) {
        doc = { id: this.ids.newId(), ...key, createdAt: now, updatedAt: now };
        this.store.documents.insert(doc);
      }
      const contentHash = this.versionHash(doc, content);
      const versions = this.store.versions.list(doc.id);
      const latest = versions.at(-1);
      if (latest && latest.contentHash === contentHash && latest.status !== 'rejected') {
        return { version: latest, created: false, report: checks };
      }
      const version: DocumentVersion = {
        id: this.ids.newId(),
        documentId: doc.id,
        number: (latest?.number ?? 0) + 1,
        status: 'draft',
        origin: opts.origin,
        content,
        contentHash,
        factsSnapshot: factSnapshot(set, referencedFacts(content)),
        changeSummary: opts.changeSummary,
        checks,
        approvedHash: null,
        decidedAt: null,
        createdAt: now,
        updatedAt: now,
      };
      this.store.versions.insert(version);
      this.store.documents.touch(doc.id, now);
      this.log(version, 'created', opts.origin === 'host' ? 'host' : 'user_cli', {
        errors: checks.errors,
        warnings: checks.warnings,
      });
      return { version, created: true, report: checks };
    });
  }

  /** The other-language version of the same document line, if one exists. */
  counterpart(version: DocumentVersion): DocumentVersion | null {
    const doc = this.getDocument(version.documentId);
    for (const l of otherLocales(doc.locale)) {
      const other = this.findDocument({
        kind: doc.kind,
        purpose: doc.purpose,
        locale: l,
        jobId: doc.jobId,
      });
      if (!other) continue;
      const latest = this.store.versions
        .list(other.id)
        .filter((v) => v.status !== 'rejected')
        .at(-1);
      if (latest) return latest;
    }
    return null;
  }

  /**
   * Re-runs every check against the current profile: claims and copied facts, facts edited
   * since the version was made, and agreement with the other-language version.
   */
  check(versionId: string): CheckReport {
    const version = this.getVersion(versionId);
    const doc = this.getDocument(version.documentId);
    const set = this.facts();
    const job = doc.jobId ? this.store.jobs.get(doc.jobId) : undefined;
    const issues: CheckIssue[] = [];
    const changed = changedFacts(set, version.factsSnapshot);
    if (changed.length) {
      issues.push({
        severity: 'error',
        code: 'FACTS_CHANGED',
        path: null,
        refs: changed,
        message: `${changed.length} fact${changed.length === 1 ? '' : 's'} used by this version changed or were removed since it was made. Create a new version.`,
      });
    }
    const reports = [
      report(issues),
      validateDocument(version.content, set, {
        host: version.origin === 'host',
        job: job ? { id: job.id, text: job.text } : null,
      }),
    ];
    const other = this.counterpart(version);
    if (other) reports.push(compareCounterparts(version.content, other.content, set));
    return mergeReports(...reports);
  }

  /**
   * Approves a version. Called only by the interactive `careerpilot resume review` command,
   * never by an MCP tool. Binds to the content hash shown and refuses while any check fails.
   */
  approve(versionId: string, shownHash: string, check: ApprovalCheck): DocumentVersion {
    return this.store.transaction(() => {
      const v = this.getVersion(versionId);
      if (v.status !== 'draft')
        throw new CareerPilotError('INVALID_STATE', `Version is already ${v.status}`);
      if (v.contentHash !== shownHash) {
        throw new CareerPilotError(
          'CONFLICT',
          'This version changed after it was shown. Review it again.',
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
          'Approval is refused inside an AI agent session. Run careerpilot resume review in your own terminal.',
        );
      }
      const r = this.check(v.id);
      if (r.errors > 0) {
        throw new CareerPilotError(
          'VALIDATION',
          `This version has ${r.errors} problem${r.errors === 1 ? '' : 's'} and cannot be approved.`,
          r.issues.filter((i) => i.severity === 'error').map((i) => i.message),
        );
      }
      const now = this.clock.now();
      this.store.versions.setStatus(v.id, 'approved', v.contentHash, now, now);
      const next = this.getVersion(v.id);
      this.log(next, 'approved', 'user_cli', { check, warnings: r.warnings });
      return next;
    });
  }

  reject(versionId: string, reason: string | null): DocumentVersion {
    return this.store.transaction(() => {
      const v = this.getVersion(versionId);
      if (v.status === 'rejected') return v;
      const now = this.clock.now();
      this.store.versions.setStatus(v.id, 'rejected', null, now, now);
      const next = this.getVersion(v.id);
      this.log(next, 'rejected', 'user_cli', {
        previousStatus: v.status,
        reason: reason?.slice(0, 500) ?? null,
      });
      return next;
    });
  }

  reopen(versionId: string): DocumentVersion {
    return this.store.transaction(() => {
      const v = this.getVersion(versionId);
      if (v.status === 'draft') return v;
      const now = this.clock.now();
      this.store.versions.setStatus(v.id, 'draft', null, null, now);
      const next = this.getVersion(v.id);
      this.log(next, 'reopened', 'user_cli', { previousStatus: v.status });
      return next;
    });
  }

  /** Whether an export of this version may be marked final, and why not. */
  exportState(versionId: string): ExportState {
    const v = this.getVersion(versionId);
    const reasons: string[] = [];
    if (v.status !== 'approved') reasons.push(`the version is ${v.status}, not approved`);
    else if (v.approvedHash !== v.contentHash)
      reasons.push('the approval does not match the content');
    const r = this.check(v.id);
    if (r.errors > 0)
      reasons.push(
        `${r.errors} check${r.errors === 1 ? '' : 's'} fail now (run "careerpilot resume check")`,
      );
    return { final: reasons.length === 0, reasons };
  }

  recordExport(
    versionId: string,
    details: { format: string; file: string; final: boolean; experimental?: boolean },
  ): void {
    const v = this.getVersion(versionId);
    this.log(v, 'exported', 'user_cli', details);
  }

  compare(aId: string, bId: string): VersionComparison {
    return compareDocumentVersions(this.getVersion(aId).content, this.getVersion(bId).content);
  }

  private log(
    v: DocumentVersion,
    action: VersionAction,
    actor: VersionActor,
    details: Record<string, unknown>,
  ): void {
    this.store.events.append({
      id: this.ids.newId(),
      versionId: v.id,
      action,
      actor,
      at: this.clock.now(),
      contentHash: v.contentHash,
      details,
    });
  }
}

/**
 * Whether an evidence item may be shown to AI hosts: items from project files or git metadata
 * only when their project is shared (sharing level other than `none`).
 */
export function evidenceVisibleToHost(item: EvidenceItem, sharedProjectIds: Set<string>): boolean {
  const fromProject = item.source.type === 'project_file' || item.source.type === 'git_metadata';
  if (!fromProject) return true;
  return item.source.projectId !== null && sharedProjectIds.has(item.source.projectId);
}
