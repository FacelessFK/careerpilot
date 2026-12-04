import { createHash, randomUUID } from 'node:crypto';
import type { Clock, Hasher, IdGenerator } from '@careerpilot/core';

export const systemClock: Clock = { now: () => new Date().toISOString() };
export const uuidGenerator: IdGenerator = { newId: () => randomUUID() };
export const sha256Hasher: Hasher = {
  hash: (text) => createHash('sha256').update(text, 'utf8').digest('hex'),
};

export function sha256(data: string | Uint8Array): string {
  return createHash('sha256').update(data).digest('hex');
}

/** Timestamp safe for file names on every OS, e.g. 20261204T143000Z. */
export function fileTimestamp(date: Date = new Date()): string {
  return date
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\.\d{3}/, '');
}
