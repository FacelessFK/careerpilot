import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { APP_VERSION, isCareerPilotError, LOCALES, type ProfileService } from '@careerpilot/core';
import { migrationStatus, type CareerPilotContext } from '@careerpilot/infra';

/**
 * CareerPilot's MCP server. v0.1 exposes read-only tools only.
 *
 * Hard rules (tested):
 * - No tool can approve, submit, send, apply, delete or restore anything.
 * - No generic filesystem, shell or HTTP tool.
 * - Work-eligibility details are never returned; only whether they are configured.
 * - Nothing is written to stdout except MCP protocol messages (logs go to stderr).
 */
export type ContextFactory = () => CareerPilotContext;

const READ_ONLY = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

function ok(value: unknown): CallToolResult {
  return {
    content: [{ type: 'text', text: JSON.stringify(value, null, 2) }],
    structuredContent: value as Record<string, unknown>,
  };
}

function fail(error: unknown): CallToolResult {
  const message = isCareerPilotError(error)
    ? [error.message, ...error.details].join('\n')
    : 'CareerPilot could not complete this request. Ask the user to run "careerpilot doctor".';
  return { content: [{ type: 'text', text: message }], isError: true };
}

export function createMcpServer(openContext: ContextFactory): McpServer {
  const server = new McpServer(
    { name: 'careerpilot', version: APP_VERSION },
    {
      instructions:
        "CareerPilot is the user's local career data store. Use these tools to read the candidate profile, job preferences and registered projects. " +
        'Never invent experience, skills, dates or metrics that are not in the profile. ' +
        'This version (v0.1) is read-only: ask the user to make changes with the careerpilot CLI in their own terminal. ' +
        'Approvals are never done by an AI agent.',
    },
  );

  const withService = (
    fn: (service: ProfileService, ctx: CareerPilotContext) => unknown,
  ): CallToolResult => {
    let ctx: CareerPilotContext | undefined;
    try {
      ctx = openContext();
      return ok(fn(ctx.service, ctx));
    } catch (error) {
      return fail(error);
    } finally {
      ctx?.close();
    }
  };

  server.registerTool(
    'get_careerpilot_status',
    {
      title: 'CareerPilot status',
      description:
        'Returns the CareerPilot version, schema version and how complete the local profile is (counts only, no personal details).',
      inputSchema: {},
      annotations: READ_ONLY,
    },
    () =>
      withService((service, ctx) => {
        const status = migrationStatus(ctx.db);
        const eligibility = service.getEligibility();
        return {
          appVersion: APP_VERSION,
          schemaVersion: status.current,
          hasProfile: service.getProfile() !== undefined,
          counts: {
            experiences: service.listExperiences().length,
            education: service.listEducation().length,
            skills: service.listSkills().length,
            languages: service.listLanguages().length,
            achievements: service.listAchievements().length,
            projectFolders: service.listProjectFolders().length,
            staleTranslations: service.listTexts().filter((t) => t.stale).length,
          },
          workEligibilityConfigured: eligibility.workFromCountry !== null,
          capabilities: {
            projectScanning: false,
            jobDiscovery: false,
            resumeGeneration: false,
            writeTools: false,
          },
        };
      }),
  );

  server.registerTool(
    'get_candidate_profile',
    {
      title: 'Get candidate profile',
      description:
        'Returns the candidate profile (contact, headline, summary, experience, achievements, education, skills, languages) in English ("en") or Persian ("fa"). ' +
        'Text missing in the requested language falls back to the other language and is marked fallback=true. stale=true means the translation is out of date. ' +
        'Work-eligibility details are not included.',
      inputSchema: {
        locale: z
          .enum(LOCALES)
          .optional()
          .describe('Language for descriptive text; defaults to the profile default'),
      },
      annotations: READ_ONLY,
    },
    ({ locale }) =>
      withService((service) => {
        const view = service.view(locale);
        const { preferences: _preferences, ...rest } = view;
        return rest;
      }),
  );

  server.registerTool(
    'get_job_preferences',
    {
      title: 'Get job preferences',
      description:
        'Returns target roles, seniority, employment types (full_time, contract), markets (iran, international), target countries, work arrangements, salary floor, timezone and resume languages.',
      inputSchema: {},
      annotations: READ_ONLY,
    },
    () => withService((service) => service.getPreferences()),
  );

  server.registerTool(
    'list_project_folders',
    {
      title: 'List registered project folders',
      description:
        'Lists the project folders the user registered for future analysis. Registration is consent only; CareerPilot v0.1 does not scan or read these folders.',
      inputSchema: {},
      annotations: READ_ONLY,
    },
    () =>
      withService((service) => ({
        projects: service.listProjectFolders().map((p) => ({
          id: p.id,
          name: p.name,
          path: p.path,
          registeredAt: p.createdAt,
          lastScannedAt: p.lastScannedAt,
        })),
        scanningAvailable: false,
      })),
  );

  server.registerTool(
    'list_profile_translations',
    {
      title: 'List profile translations',
      description:
        'Lists descriptive profile texts by language with their translation state, so you can tell the user which English or Persian texts are missing or out of date.',
      inputSchema: {
        staleOnly: z
          .boolean()
          .optional()
          .describe('Only return texts whose translation is out of date'),
      },
      annotations: READ_ONLY,
    },
    ({ staleOnly }) =>
      withService((service) => ({
        texts: service
          .listTexts()
          .filter((t) => !staleOnly || t.stale)
          .map((t) => ({
            entityType: t.entityType,
            entityId: t.entityId,
            field: t.field,
            locale: t.locale,
            text: t.text,
            status: t.status,
            stale: t.stale,
            behind: t.behind,
          })),
      })),
  );

  return server;
}

/** Names of every tool this server registers (used by tests and docs). */
export const MCP_TOOL_NAMES = [
  'get_careerpilot_status',
  'get_candidate_profile',
  'get_job_preferences',
  'list_project_folders',
  'list_profile_translations',
] as const;
