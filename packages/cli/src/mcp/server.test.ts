import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildExport, openCareerPilot, type CareerPilotContext } from '@careerpilot/infra';
import { createMcpServer, MCP_TOOL_NAMES, MCP_WRITE_TOOLS } from './server.js';

let root: string;
let dataDir: string;
let client: Client;

async function connect(dir: string): Promise<Client> {
  const server = createMcpServer(() => openCareerPilot({ dataDir: dir }));
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);
  const c = new Client({ name: 'test', version: '0' });
  await c.connect(clientTransport);
  return c;
}

function seed(ctx: CareerPilotContext) {
  const s = ctx.service;
  s.updateProfile({ fullName: 'Sara Ahmadi', email: 'sara@example.com', defaultLocale: 'en' });
  s.setText({
    entityType: 'profile',
    entityId: 'profile',
    field: 'summary',
    locale: 'en',
    text: 'Backend developer',
  });
  s.addExperience({
    employerName: 'Digikala',
    title: 'Backend Developer',
    startDate: '2021-03',
    current: true,
  });
  s.setSkill({ name: 'TypeScript' });
  s.updatePreferences({ targetRoles: ['Backend Developer'], markets: ['international'] });
  s.updateEligibility({
    workFromCountry: 'IR',
    rightToWorkCountries: ['IR'],
    needsSponsorship: true,
    relocationWilling: true,
    relocationCountries: ['DE'],
  });
}

function dataFingerprint(): string {
  const ctx = openCareerPilot({ dataDir });
  try {
    const { manifest } = buildExport(ctx.db, ctx.paths, new Date('2026-01-01T00:00:00Z'));
    return manifest.dataSha256;
  } finally {
    ctx.close();
  }
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'cp mcp '));
  dataDir = join(root, 'data');
  const ctx = openCareerPilot({ dataDir, create: true });
  seed(ctx);
  ctx.close();
  client = await connect(dataDir);
});

afterEach(async () => {
  await client.close();
  rmSync(root, { recursive: true, force: true });
});

const FORBIDDEN_WORDS = [
  'approve',
  'submit',
  'send',
  'apply',
  'delete',
  'remove',
  'restore',
  'review',
  'exec',
  'shell',
  'file',
  'files',
  'http',
  'fetch',
  'write',
  'update',
  'save',
  'set',
  'export',
  'final',
  'publish',
  'email',
  'url',
];

describe('MCP server', () => {
  it('registers only the documented tools; only proposal and draft tools write', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([...MCP_TOOL_NAMES].sort());
    expect([...MCP_WRITE_TOOLS]).toEqual([
      'propose_evidence',
      'add_job_posting',
      'propose_resume_draft',
      'propose_cover_letter_draft',
    ]);
    for (const tool of tools) {
      for (const word of tool.name.split('_'))
        expect(FORBIDDEN_WORDS, tool.name).not.toContain(word);
      const writes = (MCP_WRITE_TOOLS as readonly string[]).includes(tool.name);
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(!writes);
      expect(tool.annotations?.destructiveHint, tool.name).toBe(false);
    }
  });

  it('no read tool can change stored data or approval state', async () => {
    const before = dataFingerprint();
    const { tools } = await client.listTools();
    for (const tool of tools) {
      if ((MCP_WRITE_TOOLS as readonly string[]).includes(tool.name)) continue;
      for (const args of [{}, { locale: 'fa' }, { staleOnly: true }]) {
        const allowed = Object.keys(tool.inputSchema.properties ?? {});
        const filtered = Object.fromEntries(
          Object.entries(args).filter(([k]) => allowed.includes(k)),
        );
        await client.callTool({ name: tool.name, arguments: filtered });
      }
    }
    expect(dataFingerprint()).toBe(before);
  });

  it('returns the profile without work-eligibility details', async () => {
    const result = await client.callTool({ name: 'get_candidate_profile', arguments: {} });
    expect(result.isError).toBeFalsy();
    const profile = result.structuredContent as {
      profile: { fullName: string; summary: { text: string } };
    };
    expect(profile.profile.fullName).toBe('Sara Ahmadi');
    expect(profile.profile.summary.text).toBe('Backend developer');
    const text = JSON.stringify(result);
    for (const leak of [
      'needsSponsorship',
      'rightToWork',
      'relocationCountries',
      'workFromCountry',
    ])
      expect(text).not.toContain(leak);
  });

  it('reports status counts and that eligibility is configured, without details', async () => {
    const result = await client.callTool({ name: 'get_careerpilot_status', arguments: {} });
    expect(result.structuredContent).toMatchObject({
      hasProfile: true,
      counts: { experiences: 1, skills: 1 },
      workEligibilityConfigured: true,
      capabilities: {
        writeTools: [...MCP_WRITE_TOOLS],
        resumeGeneration: 'drafts_only',
        export: 'cli_only_after_user_approval',
        projectScanning: 'cli_only_with_user_consent',
      },
    });
    expect(JSON.stringify(result)).not.toContain('"DE"');
  });

  it('returns preferences, project folders and translations', async () => {
    const prefs = await client.callTool({ name: 'get_job_preferences', arguments: {} });
    expect(prefs.structuredContent).toMatchObject({ targetRoles: ['Backend Developer'] });
    const projects = await client.callTool({ name: 'list_project_folders', arguments: {} });
    expect(projects.structuredContent).toMatchObject({ projects: [] });
    const texts = await client.callTool({
      name: 'list_profile_translations',
      arguments: { staleOnly: false },
    });
    expect((texts.structuredContent as { texts: unknown[] }).texts).toHaveLength(1);
  });

  it('rejects invalid arguments', async () => {
    const result = await client.callTool({
      name: 'get_candidate_profile',
      arguments: { locale: 'de' },
    });
    expect(result.isError).toBe(true);
  });

  it('returns a helpful error when CareerPilot is not set up', async () => {
    const other = await connect(join(root, 'missing'));
    const result = await other.callTool({ name: 'get_candidate_profile', arguments: {} });
    expect(result.isError).toBe(true);
    expect(JSON.stringify(result.content)).toMatch(/npm run setup/);
    await other.close();
  });
});
