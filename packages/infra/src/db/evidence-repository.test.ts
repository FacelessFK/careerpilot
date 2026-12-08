import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { EvidenceService, type EvidenceProposal } from '@careerpilot/core';
import {
  fakeClock,
  sequentialIds,
  testHasher,
} from '../../../core/src/test-support/memory-store.js';
import { tempDir, testDrivers } from '../test-support/tmp.js';
import { createEvidenceStore } from './evidence-repository.js';
import { migrate } from './migrations.js';
import { openDriver } from './open.js';

const proposal: EvidenceProposal = {
  kind: 'skill',
  skillId: 'react',
  subject: 'React',
  description: 'Project "web" imports react.',
  basis: 'observed',
  confidence: 'high',
  source: {
    type: 'resume',
    projectId: null,
    scanId: null,
    importId: null,
    path: 'cv.md',
    line: 3,
    excerpt: 'React',
    reference: null,
  },
  profileUpdate: {
    target: 'experience',
    employerName: 'A',
    title: 'B',
    startDate: '2020',
    endDate: null,
    current: true,
    dateText: '2020 - now',
  },
  dedupeKey: 'k1',
};

const check = { stdinIsTty: true, stdoutIsTty: true, hostMarkers: [], codeConfirmed: true };

for (const driver of testDrivers()) {
  describe(`evidence store (${driver})`, () => {
    function open() {
      const tmp = tempDir();
      const db = openDriver(driver, join(tmp.dir, 'e.db'));
      migrate(db);
      const service = new EvidenceService({
        store: createEvidenceStore(db),
        clock: fakeClock(),
        ids: sequentialIds(),
        hasher: testHasher,
      });
      return { db, service, done: () => (db.close(), tmp.cleanup()) };
    }

    it('round-trips items and the audit trail', () => {
      const { service, done } = open();
      try {
        const [item] = service.propose([proposal], 'resume_import').items;
        const approved = service.approve(item!.id, item!.contentHash, check);
        expect(service.get(item!.id)).toEqual(approved);
        expect(service.history(item!.id).map((e) => [e.action, e.actor])).toEqual([
          ['proposed', 'resume_import'],
          ['approved', 'user_cli'],
        ]);
        expect(service.list({ status: 'approved', kind: 'skill' })).toHaveLength(1);
      } finally {
        done();
      }
    });

    it('makes the audit trail append-only and approvals CLI-only at the database level', () => {
      const { db, service, done } = open();
      try {
        const [item] = service.propose([proposal], 'scanner').items;
        expect(() => db.run("UPDATE evidence_events SET action = 'approved'")).toThrow(
          /append-only/,
        );
        expect(() => db.run('DELETE FROM evidence_events')).toThrow(/append-only/);
        expect(() =>
          db.run(
            "INSERT INTO evidence_events (id, evidence_id, action, actor, at, content_hash) VALUES ('x', ?, 'approved', 'host', 't', 'h')",
            item!.id,
          ),
        ).toThrow(/CHECK/);
        expect(() =>
          db.run("UPDATE evidence_items SET status = 'approved' WHERE id = ?", item!.id),
        ).toThrow(/CHECK/);
      } finally {
        done();
      }
    });
  });
}

describe('migration 0002 from a v0.1 database', () => {
  it('keeps registered projects and defaults AI sharing to none', () => {
    const tmp = tempDir();
    const db = openDriver('node:sqlite', join(tmp.dir, 'old.db'));
    try {
      migrate(db, { targetVersion: 1 });
      db.run(
        "INSERT INTO project_folders (id, name, path, real_path, created_at, updated_at) VALUES ('p', 'demo', '/x', '/x', 't', 't')",
      );
      migrate(db);
      expect(db.get('SELECT ai_sharing FROM project_folders')).toEqual({ ai_sharing: 'none' });
      expect(db.get('SELECT max(version) AS v FROM schema_migrations')).toEqual({ v: 3 });
    } finally {
      db.close();
      tmp.cleanup();
    }
  });
});
