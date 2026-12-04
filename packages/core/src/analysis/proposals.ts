import type { EvidenceProposal } from '../evidence/service.js';
import type { EvidenceKind } from '../evidence/model.js';
import type { Finding, ProjectAnalysis } from './types.js';

function kindFor(f: Finding): EvidenceKind {
  switch (f.category) {
    case 'architecture':
      return 'architecture';
    case 'functionality':
      return 'functionality';
    case 'contribution':
      return 'practice';
    default:
      return f.key.startsWith('tech:') ? 'skill' : 'practice';
  }
}

/**
 * Turns scan findings into evidence proposals. Every proposal says what the project shows,
 * not what the user did: approving it is the user's statement that they did that work.
 */
export function proposalsFromAnalysis(
  analysis: ProjectAnalysis,
  project: { id: string; name: string },
  scanId: string,
): EvidenceProposal[] {
  return analysis.findings.map((f) => {
    const first = f.evidence[0];
    return {
      kind: kindFor(f),
      skillId: f.skillId,
      subject: f.name,
      description: `Project "${project.name}": ${f.summary}`,
      basis: f.basis,
      confidence: f.confidence,
      source: {
        type: f.category === 'contribution' ? 'git_metadata' : 'project_file',
        projectId: project.id,
        scanId,
        importId: null,
        path: first?.path ?? null,
        line: first?.line ?? null,
        excerpt: first?.excerpt ?? null,
        reference: first?.reference ?? null,
      },
      profileUpdate: null,
      dedupeKey: `scan:${project.id}:${f.key}`,
    };
  });
}
