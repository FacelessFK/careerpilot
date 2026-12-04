import { describe, expect, it } from 'vitest';
import { CareerPilotError } from '../errors.js';
import { memoryEvidenceStore } from '../test-support/memory-evidence-store.js';
import { buildHostProposal } from './host.js';
import type { ApprovalCheck } from './model.js';
import { EvidenceService, type EvidenceProposal } from './service.js';

function setup() {
  const store = memoryEvidenceStore();
  let n = 0;
  let t = 0;
  const service = new EvidenceService({
    store,
    clock: { now: () => new Date(Date.UTC(2026, 0, 1, 0, 0, t++)).toISOString() },
    ids: { newId: () => `id-${++n}` },
    hasher: { hash: (s) => `h:${s}` },
  });
  return { store, service };
}

const proposal = (over: Partial<EvidenceProposal> = {}): EvidenceProposal => ({
  kind: 'skill',
  skillId: 'react',
  subject: 'React',
  description: 'Project "web": declares react and imports it.',
  basis: 'observed',
  confidence: 'high',
  source: {
    type: 'project_file',
    projectId: 'p1',
    scanId: 's1',
    importId: null,
    path: 'package.json',
    line: 5,
    excerpt: '"react": "^19.0.0"',
    reference: null,
  },
  dedupeKey: 'scan:p1:tech:react',
  ...over,
});

const goodCheck: ApprovalCheck = {
  stdinIsTty: true,
  stdoutIsTty: true,
  hostMarkers: [],
  codeConfirmed: true,
};

describe('EvidenceService', () => {
  it('stores proposals as proposed and logs an audit event', () => {
    const { service } = setup();
    const r = service.propose([proposal()], 'scanner');
    expect(r.created).toBe(1);
    const [item] = service.list();
    expect(item?.status).toBe('proposed');
    expect(item?.origin).toBe('scanner');
    expect(service.history(item!.id).map((e) => e.action)).toEqual(['proposed']);
  });

  it('refreshes proposed items on rescan but never changes decided ones', () => {
    const { service } = setup();
    const [item] = service.propose([proposal()], 'scanner').items;
    const again = service.propose([proposal({ description: 'changed' })], 'scanner');
    expect(again.updated).toBe(1);
    const current = service.get(item!.id);
    service.approve(current.id, current.contentHash, goodCheck);
    const third = service.propose([proposal({ description: 'changed again' })], 'scanner');
    expect(third.keptDecided).toBe(1);
    expect(service.get(item!.id).description).toBe('changed');
    expect(service.get(item!.id).status).toBe('approved');
  });

  it('approval binds to the content hash that was shown', () => {
    const { service } = setup();
    const [item] = service.propose([proposal()], 'scanner').items;
    expect(() => service.approve(item!.id, 'stale-hash', goodCheck)).toThrow(/changed after/);
    const approved = service.approve(item!.id, item!.contentHash, goodCheck);
    expect(approved.status).toBe('approved');
    expect(approved.approvedHash).toBe(item!.contentHash);
  });

  it('refuses approval without a terminal, typed code, or inside an AI host', () => {
    const { service } = setup();
    const [item] = service.propose([proposal()], 'scanner').items;
    for (const bad of [
      { ...goodCheck, stdinIsTty: false },
      { ...goodCheck, stdoutIsTty: false },
      { ...goodCheck, codeConfirmed: false },
      { ...goodCheck, hostMarkers: ['CLAUDECODE'] },
    ]) {
      expect(() => service.approve(item!.id, item!.contentHash, bad)).toThrow(CareerPilotError);
    }
    expect(service.get(item!.id).status).toBe('proposed');
  });

  it('any edit returns an approved item to proposed and records before/after', () => {
    const { service } = setup();
    const [item] = service.propose([proposal()], 'scanner').items;
    service.approve(item!.id, item!.contentHash, goodCheck);
    const edited = service.edit(item!.id, { description: 'I built the UI with React.' });
    expect(edited.status).toBe('proposed');
    expect(edited.approvedHash).toBeNull();
    expect(edited.edited).toBe(true);
    const events = service.history(item!.id);
    expect(events.map((e) => e.action)).toEqual(['proposed', 'approved', 'edited']);
    expect(events[2]?.details['before']).toMatchObject({ description: item!.description });
  });

  it('a rescan does not overwrite the user edits', () => {
    const { service } = setup();
    const [item] = service.propose([proposal()], 'scanner').items;
    service.edit(item!.id, { description: 'Mine' });
    const r = service.propose([proposal({ description: 'machine text' })], 'scanner');
    expect(r.unchanged).toBe(1);
    expect(service.get(item!.id).description).toBe('Mine');
  });

  it('unsupported items need the user note before approval', () => {
    const { service } = setup();
    const p = buildHostProposal(
      { kind: 'skill', skill: 'Kubernetes', description: 'Deployed to k8s' },
      {
        verified: false,
        projectId: null,
        scanId: null,
        path: null,
        line: null,
        reason: 'no source',
      },
      (s) => String(s.length),
    );
    const [item] = service.propose([p], 'host').items;
    expect(item?.basis).toBe('unsupported');
    expect(item?.confidence).toBe('low');
    expect(() => service.approve(item!.id, item!.contentHash, goodCheck)).toThrow(/note/);
    const noted = service.edit(item!.id, { userNote: 'Ran the production cluster at Acme 2023.' });
    expect(service.approve(noted.id, noted.contentHash, goodCheck).status).toBe('approved');
  });

  it('host proposals are never observed and verified ones are capped at medium', () => {
    const p = buildHostProposal(
      {
        kind: 'skill',
        skill: 'Postgres',
        description: 'Uses pg pool',
        excerpt: 'new Pool(',
        confidence: 'high',
      },
      { verified: true, projectId: 'p1', scanId: 's1', path: 'src/db.ts', line: 3, reason: null },
      (s) => String(s.length),
    );
    expect(p.basis).toBe('inferred');
    expect(p.confidence).toBe('medium');
    expect(p.skillId).toBe('postgresql');
    expect(p.description).toMatch(/^AI host statement:/);
  });

  it('rejects and reopens with audit events; history is append-only', () => {
    const { service, store } = setup();
    const [item] = service.propose([proposal()], 'scanner').items;
    service.reject(item!.id, 'not mine');
    service.reopen(item!.id);
    expect(service.get(item!.id).status).toBe('proposed');
    expect(store.rawEvents.map((e) => e.action)).toEqual(['proposed', 'rejected', 'reopened']);
    expect('update' in store.events).toBe(false);
    expect('remove' in store.events).toBe(false);
  });

  it('skill confidence counts approved evidence only', () => {
    const { service } = setup();
    const r = service.propose(
      [
        proposal(),
        proposal({
          skillId: 'docker',
          subject: 'Docker',
          dedupeKey: 'k2',
          basis: 'inferred',
          confidence: 'medium',
        }),
        proposal({ skillId: 'redis', subject: 'Redis', dedupeKey: 'k3' }),
      ],
      'scanner',
    );
    const [react, docker] = r.items;
    service.approve(react!.id, react!.contentHash, goodCheck);
    service.approve(docker!.id, docker!.contentHash, goodCheck);
    const summary = Object.fromEntries(
      service.skillSummary().map((s) => [s.skillId, s.confidence]),
    );
    expect(summary).toEqual({ react: 'verified', docker: 'supported', redis: 'claimed' });
  });

  it('clips excerpts and strips control characters', () => {
    const { service } = setup();
    const long = 'x'.repeat(1000) + '\u0007';
    const [item] = service.propose(
      [proposal({ source: { ...proposal().source, excerpt: long } })],
      'scanner',
    ).items;
    expect(item!.source.excerpt!.length).toBeLessThanOrEqual(300);
    expect(item!.source.excerpt).not.toContain('\u0007');
  });
});
