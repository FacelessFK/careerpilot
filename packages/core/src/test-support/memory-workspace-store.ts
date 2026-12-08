import type { JobPosting } from '../workspace/jobs.js';
import type {
  DocumentVersion,
  VersionEvent,
  WorkspaceDocument,
  WorkspaceStore,
} from '../workspace/service.js';

/** In-memory WorkspaceStore for core tests. Mirrors the SQL store's semantics. */
export function memoryWorkspaceStore(): WorkspaceStore {
  let jobs = new Map<string, JobPosting>();
  let docs = new Map<string, WorkspaceDocument>();
  let versions = new Map<string, DocumentVersion>();
  let events: VersionEvent[] = [];
  const clone = <T>(v: T): T => (v === undefined ? v : (JSON.parse(JSON.stringify(v)) as T));
  return {
    transaction<T>(fn: () => T): T {
      const snap = {
        jobs: new Map(jobs),
        docs: new Map(docs),
        versions: new Map(versions),
        events: [...events],
      };
      try {
        return fn();
      } catch (e) {
        ({ jobs, docs, versions, events } = snap);
        throw e;
      }
    },
    jobs: {
      list: () => [...jobs.values()].map(clone),
      get: (id) => (jobs.has(id) ? clone(jobs.get(id)) : undefined),
      getByHash: (h) => clone([...jobs.values()].find((j) => j.textHash === h)),
      insert: (j) => void jobs.set(j.id, clone(j)),
      update: (j) => void jobs.set(j.id, clone(j)),
    },
    documents: {
      list: () => [...docs.values()].map(clone),
      get: (id) => (docs.has(id) ? clone(docs.get(id)) : undefined),
      insert: (d) => void docs.set(d.id, clone(d)),
      touch: (id, at) => {
        const d = docs.get(id);
        if (d) docs.set(id, { ...d, updatedAt: at });
      },
    },
    versions: {
      list: (documentId) =>
        [...versions.values()]
          .filter((v) => !documentId || v.documentId === documentId)
          .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.number - b.number)
          .map(clone),
      get: (id) => (versions.has(id) ? clone(versions.get(id)) : undefined),
      insert: (v) => void versions.set(v.id, clone(v)),
      setStatus: (id, status, approvedHash, decidedAt, updatedAt) => {
        const v = versions.get(id);
        if (!v) throw new Error(`No version ${id}`);
        versions.set(id, { ...v, status, approvedHash, decidedAt, updatedAt });
      },
    },
    events: {
      append: (e) => void events.push(clone(e)),
      list: (versionId) => events.filter((e) => !versionId || e.versionId === versionId).map(clone),
    },
  };
}
