import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { ApprovalCheck } from '@careerpilot/core';
import { openCareerPilot } from '../runtime.js';
import { tempDir, testDrivers } from '../test-support/tmp.js';
import { migrate } from './migrations.js';
import { openDriver } from './open.js';

const HUMAN: ApprovalCheck = {
  stdinIsTty: true,
  stdoutIsTty: true,
  hostMarkers: [],
  codeConfirmed: true,
};

const JOB = `Backend Engineer

Requirements:
- 3+ years with TypeScript and PostgreSQL
- Experience with Docker`;

for (const driver of testDrivers()) {
  describe(`workspace storage (${driver})`, () => {
    function open() {
      const tmp = tempDir();
      const ctx = openCareerPilot({ dataDir: join(tmp.dir, 'data'), driver, create: true });
      ctx.service.updateProfile({ fullName: 'Sara Ahmadi', email: 'sara@example.com' });
      ctx.service.setText({
        entityType: 'profile',
        entityId: 'profile',
        field: 'summary',
        locale: 'en',
        text: 'Backend developer with 5 years of TypeScript.',
      });
      ctx.service.setSkill({ name: 'TypeScript' });
      return {
        ctx,
        done: () => {
          ctx.close();
          tmp.cleanup();
        },
      };
    }

    it('round-trips jobs, versions, approvals and events', () => {
      const { ctx, done } = open();
      try {
        const { job } = ctx.workspace.addJob({ text: JOB, source: 'pasted_text', company: 'Acme' });
        expect(ctx.workspace.getJob(job.id)).toEqual(job);
        const v = ctx.workspace.tailor(job.id, 'en').version;
        if (!v) throw new Error('no version');
        expect(ctx.workspace.getVersion(v.id)).toEqual(v);
        ctx.workspace.approve(v.id, v.contentHash, HUMAN);
        expect(ctx.workspace.getVersion(v.id).status).toBe('approved');
        ctx.workspace.recordExport(v.id, { format: 'md', file: 'x.md', final: true });
        expect(ctx.workspace.history(v.id).map((e) => e.action)).toEqual([
          'created',
          'approved',
          'exported',
        ]);
      } finally {
        done();
      }
    });

    it('refuses to change version content, rewrite events or record approvals by a host', () => {
      const { ctx, done } = open();
      try {
        const v = ctx.workspace.createMaster('en').version;
        if (!v) throw new Error('no version');
        expect(() =>
          ctx.db.run("UPDATE document_versions SET content = '{}' WHERE id = ?", v.id),
        ).toThrow(/immutable/);
        expect(() =>
          ctx.db.run("UPDATE document_events SET actor = 'host' WHERE version_id = ?", v.id),
        ).toThrow(/append-only/);
        expect(() => ctx.db.run('DELETE FROM document_events')).toThrow(/append-only/);
        expect(() =>
          ctx.db.run(
            "INSERT INTO document_events (id, version_id, action, actor, at, content_hash) VALUES ('e', ?, 'approved', 'host', 't', 'h')",
            v.id,
          ),
        ).toThrow(/CHECK/);
        // An approved version must carry its own content hash.
        expect(() =>
          ctx.db.run(
            "UPDATE document_versions SET status = 'approved', approved_hash = 'other' WHERE id = ?",
            v.id,
          ),
        ).toThrow(/CHECK/);
      } finally {
        done();
      }
    });
  });
}

describe('migration 0003 from a v0.2 database', () => {
  it('adds the workspace tables and keeps existing data', () => {
    const tmp = tempDir();
    const db = openDriver('node:sqlite', join(tmp.dir, 'old.db'));
    try {
      migrate(db, { targetVersion: 2 });
      db.run(
        "INSERT INTO profile (id, full_name, default_locale, version, created_at, updated_at) VALUES ('profile', 'Sara', 'fa', 1, 't', 't')",
      );
      migrate(db);
      expect(db.get('SELECT full_name FROM profile')).toEqual({ full_name: 'Sara' });
      expect(db.get('SELECT count(*) AS n FROM document_versions')).toEqual({ n: 0 });
      expect(db.get('SELECT max(version) AS v FROM schema_migrations')).toEqual({ v: 3 });
    } finally {
      db.close();
      tmp.cleanup();
    }
  });
});
