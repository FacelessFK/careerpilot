import { z } from 'zod';
import { partialDateSchema } from '../dates.js';
import { CONFIDENCE_LEVELS } from './model.js';

const text = (max: number) => z.string().trim().min(1).max(max);

/** Fields the user may change in the interactive review. */
export const evidenceEditSchema = z.strictObject({
  subject: text(120).optional(),
  description: text(1000).optional(),
  confidence: z.enum(CONFIDENCE_LEVELS).optional(),
  userNote: text(1000).nullable().optional(),
  profileUpdate: z
    .strictObject({
      fullName: text(200).optional(),
      email: z.email().max(254).optional(),
      phone: text(30).optional(),
      employerName: text(200).optional(),
      title: text(200).optional(),
      institution: text(200).optional(),
      degree: text(200).nullable().optional(),
      fieldOfStudy: text(200).nullable().optional(),
      startDate: partialDateSchema.nullable().optional(),
      endDate: partialDateSchema.nullable().optional(),
      current: z.boolean().optional(),
      languageCode: text(10).optional(),
      proficiency: text(20).nullable().optional(),
    })
    .optional(),
});
export type EvidenceEdit = z.input<typeof evidenceEditSchema>;

/**
 * Evidence an AI host may propose through MCP. Hosts can only propose; CareerPilot checks the
 * cited source itself and stores the item as `proposed` with a basis it decides.
 */
export const HOST_EVIDENCE_KINDS = ['skill', 'practice', 'architecture', 'functionality'] as const;

export const hostEvidenceInputSchema = z.strictObject({
  kind: z.enum(HOST_EVIDENCE_KINDS),
  skill: text(80).optional().describe('Skill or technology name, required for kind=skill'),
  subject: text(120).optional().describe('Short title; defaults to the skill name'),
  description: text(500).describe('What the evidence shows, in one or two sentences'),
  project: text(200)
    .optional()
    .describe('Registered project id or name, when citing a project file'),
  path: text(500).optional().describe('File path relative to the project root'),
  excerpt: text(300)
    .optional()
    .describe('Exact text copied from that file; CareerPilot checks it is really there'),
  confidence: z.enum(CONFIDENCE_LEVELS).optional(),
});
export type HostEvidenceInput = z.input<typeof hostEvidenceInputSchema>;
