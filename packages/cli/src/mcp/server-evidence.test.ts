import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { openCareerPilot, previewScan, runScan, uuidGenerator } from '@careerpilot/infra';
import { storeScan } from '../commands/projects.js';
import { createMcpServer, MCP_TOOL_NAMES, MAX_PENDING_HOST_PROPOSALS } from './server.js';

let root: string;
let dataDir: string;
let project: string;
let client: Client;

async function call(name: string, args: Record<string, unknown> = {}) {
  const r = await client.callTool({ name, arguments: args });
  return {
    isError: r.isError === true,
    data: r.structuredContent as Record<string, unknown>,
    text: JSON.stringify(r),
  };
}

beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'cp mcp ev '));
  dataDir = join(root, 'data');
  project = join(root, 'proj');
  mkdirSync(join(project, 'src'), { recursive: true });
  writeFileSync(join(project, 'package.json'), JSON.stringify({ dependencies: { express: '^5' } }));
  writeFileSync(
    join(project, 'src', 'server.ts'),
    "import express from 'express';\nconst app = express();\nexport const pool = createPool({ max: 10 });\n",
  );
  writeFileSync(join(project, '.env'), 'TOKEN=supersecretvalue123');
  writeFileSync(
    join(project, 'README.md'),
    '# Zebra Orders\n\nZebrafin handles purchase orders for small shops across the city.\n',
  );
  const ctx = openCareerPilot({ dataDir, create: true });
  ctx.service.updateProfile({ fullName: 'Sara' });
  const real = realpathSync.native(project);
  const folder = ctx.service.registerProjectFolder(
    { name: 'proj', path: project },
    { path: project, realPath: real },
  );
  const preview = previewScan(project, real);
  const consent = { method: 'confirm_flag' as const, at: 'now', previewHash: preview.previewHash };
  const out = await runScan(preview, consent, { identities: [] });
  const now = new Date().toISOString();
  storeScan(ctx, folder, {
    id: uuidGenerator.newId(),
    projectId: folder.id,
    status: 'completed',
    consent,
    limits: preview.limits,
    rootRealPath: real,
    previewHash: preview.previewHash,
    includedCount: out.report.included.length,
    excludedCount: out.report.excluded.length,
    bytesRead: out.bytesRead,
    report: out.report,
    analysis: out.analysis,
    error: null,
    startedAt: now,
    finishedAt: now,
    createdAt: now,
    updatedAt: now,
  });
  ctx.close();
  const server = createMcpServer(() => openCareerPilot({ dataDir }));
  const [a, b] = InMemoryTransport.createLinkedPair();
  await server.connect(b);
  client = new Client({ name: 'test', version: '0' });
  await client.connect(a);
});

afterEach(async () => {
  await client.close();
  rmSync(root, { recursive: true, force: true });
});

function setSharing(level: 'none' | 'summary' | 'excerpts') {
  const ctx = openCareerPilot({ dataDir });
  try {
    ctx.service.setProjectSharing('proj', level);
  } finally {
    ctx.close();
  }
}

function statuses(): string[] {
  const ctx = openCareerPilot({ dataDir });
  try {
    return ctx.evidence.list().map((i) => `${i.id}:${i.status}`);
  } finally {
    ctx.close();
  }
}

describe('MCP project privacy', () => {
  it('returns nothing about an unshared project (the default)', async () => {
    const summary = await call('get_project_summary', { project: 'proj' });
    expect(summary.data).toMatchObject({ shared: false });
    expect(summary.text).not.toContain('express');
    const evidence = await call('get_skill_evidence', { status: 'all' });
    expect((evidence.data['items'] as unknown[]).length).toBe(0);
    expect(evidence.data['hiddenBecauseNotShared']).toBeGreaterThan(0);
    const list = await call('list_project_folders');
    expect(list.text).not.toContain(project.replace(/\\/g, '\\\\'));
  });

  it('summary level returns findings without excerpts; excerpts level adds them', async () => {
    setSharing('summary');
    const s = await call('get_project_summary', { project: 'proj' });
    expect(s.text).toContain('Express');
    expect(s.text).not.toContain("import express from 'express'");
    expect(s.data['disclosure']).toMatch(/provider/);
    const e = await call('get_skill_evidence', { status: 'proposed' });
    expect(e.text).not.toContain("import express from 'express'");
    // README text is file content too: not at the summary level.
    expect(s.text).toContain('Project purpose (README)');
    expect(s.text + e.text).not.toMatch(/Zebra/);
    setSharing('excerpts');
    const s2 = await call('get_project_summary', { project: 'proj' });
    expect(s2.text).toContain("import express from 'express'");
    expect(s2.text).not.toContain('supersecretvalue');
    expect(s2.text).toContain('Zebrafin handles purchase orders');
  });

  it('never exposes a tool that scans, reads files or approves', () => {
    for (const name of MCP_TOOL_NAMES)
      expect(name).not.toMatch(/scan_|read_file|approve|review|reject/);
  });
});

describe('propose_evidence', () => {
  it('stores proposals only, verifies cited excerpts, and never approves', async () => {
    setSharing('excerpts');
    const before = statuses();
    const verified = await call('propose_evidence', {
      kind: 'skill',
      skill: 'Connection pooling',
      description: 'Configures a database connection pool.',
      project: 'proj',
      path: 'src/server.ts',
      excerpt: 'createPool({ max: 10 })',
      confidence: 'high',
    });
    expect(verified.isError).toBe(false);
    expect(verified.data).toMatchObject({
      status: 'proposed',
      basis: 'inferred',
      confidence: 'medium',
      sourceVerified: true,
    });
    const fake = await call('propose_evidence', {
      kind: 'skill',
      skill: 'Kubernetes',
      description: 'Runs on k8s',
      project: 'proj',
      path: 'src/server.ts',
      excerpt: 'kind: Deployment here',
    });
    expect(fake.data).toMatchObject({
      status: 'proposed',
      basis: 'unsupported',
      confidence: 'low',
      sourceVerified: false,
    });
    const secret = await call('propose_evidence', {
      kind: 'practice',
      description: 'Uses tokens',
      project: 'proj',
      path: '.env',
      excerpt: 'TOKEN=supersecretvalue123',
    });
    expect(secret.data).toMatchObject({ sourceVerified: false });
    expect(secret.text).not.toContain('supersecretvalue123"');
    const after = statuses();
    expect(after.filter((s) => s.endsWith(':approved'))).toEqual([]);
    expect(after.length).toBe(before.length + 3);
  });

  it('cannot verify against a project the user has not shared', async () => {
    const r = await call('propose_evidence', {
      kind: 'skill',
      skill: 'Express',
      description: 'x',
      project: 'proj',
      path: 'src/server.ts',
      excerpt: "import express from 'express';",
    });
    expect(r.data).toMatchObject({ sourceVerified: false, basis: 'unsupported' });
    expect(String(r.data['verificationNote'])).toMatch(/not shared/);
  });

  it('does not check excerpts at the summary level (no content oracle)', async () => {
    setSharing('summary');
    const r = await call('propose_evidence', {
      kind: 'skill',
      skill: 'Express',
      description: 'x',
      project: 'proj',
      path: 'src/server.ts',
      excerpt: "import express from 'express';",
    });
    expect(r.data).toMatchObject({ sourceVerified: false, basis: 'unsupported' });
    expect(String(r.data['verificationNote'])).toMatch(/"excerpts" level/);
  });

  it('rejects unknown fields such as a status or approval flag', async () => {
    for (const extra of [{ status: 'approved' }, { approved: true }, { basis: 'observed' }]) {
      const r = await call('propose_evidence', {
        kind: 'skill',
        skill: 'Go',
        description: 'x',
        ...extra,
      });
      expect(r.isError, JSON.stringify(extra)).toBe(true);
    }
    expect(statuses().some((s) => s.endsWith(':approved'))).toBe(false);
  });

  it('limits how many host proposals can wait for review', async () => {
    const ctx = openCareerPilot({ dataDir });
    try {
      ctx.evidence.propose(
        Array.from({ length: MAX_PENDING_HOST_PROPOSALS }, (_, i) => ({
          kind: 'skill' as const,
          skillId: `custom:s${i}`,
          subject: `S${i}`,
          description: 'd',
          basis: 'unsupported' as const,
          confidence: 'low' as const,
          source: {
            type: 'host_statement' as const,
            projectId: null,
            scanId: null,
            importId: null,
            path: null,
            line: null,
            excerpt: null,
            reference: null,
          },
          dedupeKey: `host:${i}`,
        })),
        'host',
      );
    } finally {
      ctx.close();
    }
    const r = await call('propose_evidence', { kind: 'skill', skill: 'Go', description: 'x' });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/careerpilot review/);
  });
});
