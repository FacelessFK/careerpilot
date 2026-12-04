import type {
  CareerStore,
  Clock,
  Collection,
  Hasher,
  IdGenerator,
  Singleton,
  TextStore,
} from '../ports.js';
import type { LocalizedText } from '../model.js';
import { ProfileService } from '../profile-service.js';

/** In-memory CareerStore used to test the core without any database. */
const structuredClone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

function collection<T extends { id: string }>(): Collection<T> & { data: Map<string, T> } {
  const data = new Map<string, T>();
  return {
    data,
    list: () => [...data.values()].map((v) => structuredClone(v)),
    get: (id) => (data.has(id) ? structuredClone(data.get(id)) : undefined),
    insert: (item) => {
      if (data.has(item.id)) throw new Error('duplicate id');
      data.set(item.id, structuredClone(item));
    },
    update: (item) => {
      if (!data.has(item.id)) throw new Error('missing id');
      data.set(item.id, structuredClone(item));
    },
    remove: (id) => data.delete(id),
  };
}

function singleton<T>(): Singleton<T> {
  let value: T | undefined;
  return {
    get: () => (value === undefined ? undefined : structuredClone(value)),
    save: (v) => {
      value = structuredClone(v);
    },
  };
}

function textStore(): TextStore {
  const texts = collection<LocalizedText>();
  return {
    list: (filter = {}) =>
      texts
        .list()
        .filter(
          (t) =>
            (!filter.entityType || t.entityType === filter.entityType) &&
            (!filter.entityId || t.entityId === filter.entityId),
        ),
    get: (entityType, entityId, field, locale) =>
      texts
        .list()
        .find(
          (t) =>
            t.entityType === entityType &&
            t.entityId === entityId &&
            t.field === field &&
            t.locale === locale,
        ),
    upsert: (t) => (texts.data.has(t.id) ? texts.update(t) : texts.insert(t)),
    remove: (id) => texts.remove(id),
    removeForEntity: (entityType, entityId) => {
      let n = 0;
      for (const t of texts.list()) {
        if (t.entityType === entityType && t.entityId === entityId) {
          texts.remove(t.id);
          n++;
        }
      }
      return n;
    },
  };
}

export function memoryStore(): CareerStore {
  return {
    transaction: (fn) => fn(),
    profile: singleton(),
    preferences: singleton(),
    eligibility: singleton(),
    experiences: collection(),
    education: collection(),
    languages: collection(),
    skills: collection(),
    achievements: collection(),
    projectFolders: collection(),
    texts: textStore(),
  };
}

export function fakeClock(start = Date.UTC(2026, 11, 4, 12, 0, 0)): Clock {
  let t = start;
  return { now: () => new Date((t += 1000)).toISOString() };
}

export function sequentialIds(): IdGenerator {
  let n = 0;
  return { newId: () => `id-${String(++n).padStart(4, '0')}` };
}

/** Deterministic, non-cryptographic hash (FNV-1a) for tests. */
export const testHasher: Hasher = {
  hash: (text) => {
    let h = 0x811c9dc5;
    for (const ch of text) {
      h ^= ch.codePointAt(0) ?? 0;
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16);
  },
};

export function memoryService(): { service: ProfileService; store: CareerStore } {
  const store = memoryStore();
  return {
    store,
    service: new ProfileService({
      store,
      clock: fakeClock(),
      ids: sequentialIds(),
      hasher: testHasher,
    }),
  };
}
