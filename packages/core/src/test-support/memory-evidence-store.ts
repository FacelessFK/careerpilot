import type { EvidenceEvent, EvidenceItem } from '../evidence/model.js';
import type { EvidenceFilter, EvidenceStore } from '../ports.js';

/** In-memory EvidenceStore for core tests. Mirrors the SQL store's semantics. */
export function memoryEvidenceStore(): EvidenceStore & { rawEvents: EvidenceEvent[] } {
  let items = new Map<string, EvidenceItem>();
  let events: EvidenceEvent[] = [];
  const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
  const matches = (i: EvidenceItem, f: EvidenceFilter) =>
    (!f.status || i.status === f.status) &&
    (!f.kind || i.kind === f.kind) &&
    (!f.origin || i.origin === f.origin) &&
    (!f.projectId || i.source.projectId === f.projectId) &&
    (!f.importId || i.source.importId === f.importId) &&
    (!f.skillId || i.skillId === f.skillId);
  const store = {
    get rawEvents() {
      return events;
    },
    transaction<T>(fn: () => T): T {
      const snapshot = { items: new Map(items), events: [...events] };
      try {
        return fn();
      } catch (error) {
        items = snapshot.items;
        events = snapshot.events;
        throw error;
      }
    },
    items: {
      list: (filter: EvidenceFilter = {}) =>
        [...items.values()].filter((i) => matches(i, filter)).map(clone),
      get: (id: string) => {
        const v = items.get(id);
        return v ? clone(v) : undefined;
      },
      getByDedupeKey: (key: string) => {
        const v = [...items.values()].find((i) => i.dedupeKey === key);
        return v ? clone(v) : undefined;
      },
      insert: (item: EvidenceItem) => {
        if (items.has(item.id)) throw new Error('duplicate id');
        items.set(item.id, clone(item));
      },
      update: (item: EvidenceItem) => {
        if (!items.has(item.id)) throw new Error('missing');
        items.set(item.id, clone(item));
      },
    },
    events: {
      append: (e: EvidenceEvent) => {
        events.push(clone(e));
      },
      list: (evidenceId?: string) =>
        events.filter((e) => !evidenceId || e.evidenceId === evidenceId).map(clone),
    },
  };
  return store;
}
