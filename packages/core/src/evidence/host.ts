import { resolveSkill } from '../skills.js';
import { CareerPilotError } from '../errors.js';
import { capConfidence, type EvidenceProposal } from './service.js';
import type { ConfidenceLevel } from './model.js';
import type { HostEvidenceInput } from './schemas.js';

/** What CareerPilot itself found when it checked a host's cited source. */
export interface SourceVerification {
  /** True when the excerpt was found in the cited file of the latest scan. */
  verified: boolean;
  projectId: string | null;
  scanId: string | null;
  path: string | null;
  line: number | null;
  /** Why verification failed, for the user and the host. */
  reason: string | null;
}

/**
 * Turns a host statement into a proposal. Hosts never decide the basis:
 * - a statement whose excerpt CareerPilot found in the cited project file is an `inferred`
 *   claim (the excerpt is real, the conclusion is the host's), capped at medium confidence;
 * - anything else is `unsupported`, low confidence, and needs the user's own note before it
 *   can be approved.
 */
export function buildHostProposal(
  input: HostEvidenceInput & { description: string; kind: EvidenceProposal['kind'] },
  verification: SourceVerification,
  hashKey: (text: string) => string,
): EvidenceProposal {
  if (input.kind === 'skill' && !input.skill) {
    throw new CareerPilotError('VALIDATION', 'kind=skill needs a skill name');
  }
  const skill = input.skill ? resolveSkill(input.skill) : null;
  const subject = input.subject ?? skill?.nameEn ?? input.description.slice(0, 80);
  const requested: ConfidenceLevel = input.confidence ?? 'medium';
  const basis = verification.verified ? 'inferred' : 'unsupported';
  const confidence = verification.verified ? capConfidence(requested, 'medium') : 'low';
  const note = verification.verified
    ? ''
    : ` (CareerPilot could not verify a source${verification.reason ? `: ${verification.reason}` : ''})`;
  return {
    kind: input.kind,
    skillId: input.kind === 'skill' ? (skill?.skillId ?? null) : null,
    subject,
    description: `AI host statement: ${input.description}${note}`,
    basis,
    confidence,
    source: {
      type: verification.verified ? 'project_file' : 'host_statement',
      projectId: verification.projectId,
      scanId: verification.scanId,
      importId: null,
      path: verification.path,
      line: verification.line,
      excerpt: input.excerpt ?? null,
      reference: null,
    },
    dedupeKey: `host:${hashKey(
      [
        input.kind,
        skill?.skillId ?? '',
        subject,
        input.description,
        verification.projectId ?? '',
        verification.path ?? '',
      ].join('\u0000'),
    )}`,
  };
}
