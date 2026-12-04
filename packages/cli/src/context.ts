import { CareerPilotError, type CareerPilotErrorCode } from '@careerpilot/core';
import {
  createLogger,
  driverFromEnv,
  openCareerPilot,
  resolveDataDir,
  type CareerPilotContext,
  type Logger,
} from '@careerpilot/infra';
import { homedir } from 'node:os';
import { APP_ROOT } from './app-paths.js';
import type { CliIo } from './io.js';

export function dataDirFor(io: CliIo): string {
  return resolveDataDir({ platform: process.platform, home: homedir(), env: io.env });
}

export function openFor(io: CliIo, create = false): CareerPilotContext {
  return openCareerPilot({
    dataDir: dataDirFor(io),
    driver: driverFromEnv(io.env),
    create,
    appRoot: APP_ROOT,
  });
}

/** Opens the data, runs fn, and always closes the database. */
export async function withContext<T>(
  io: CliIo,
  fn: (ctx: CareerPilotContext) => T | Promise<T>,
): Promise<T> {
  const ctx = openFor(io);
  try {
    return await fn(ctx);
  } finally {
    ctx.close();
  }
}

export function loggerFor(io: CliIo): Logger {
  return createLogger(
    (io.env['CAREERPILOT_LOG_LEVEL'] as 'debug' | 'info' | 'warn' | 'error' | undefined) ?? 'warn',
    (line) => io.err(line),
  );
}

/** Finds an item by full id or a unique id prefix (at least 4 characters). */
export function resolveId<T extends { id: string }>(
  items: T[],
  idOrPrefix: string,
  kind: string,
): T {
  const exact = items.find((i) => i.id === idOrPrefix);
  if (exact) return exact;
  if (idOrPrefix.length >= 4) {
    const matches = items.filter((i) => i.id.startsWith(idOrPrefix));
    if (matches.length === 1 && matches[0]) return matches[0];
    if (matches.length > 1)
      throw new CareerPilotError(
        'CONFLICT',
        `"${idOrPrefix}" matches several ${kind} entries; use more characters`,
      );
  }
  throw new CareerPilotError('NOT_FOUND', `No ${kind} with id "${idOrPrefix}"`);
}

export const EXIT_CODES: Record<CareerPilotErrorCode, number> = {
  VALIDATION: 2,
  NOT_FOUND: 3,
  CONFLICT: 4,
  SENSITIVE_DATA: 2,
  UNSUPPORTED_VERSION: 5,
  INVALID_STATE: 6,
  UNSAFE_PATH: 7,
  NOT_INTERACTIVE: 8,
  ENVIRONMENT: 9,
};

/** Requires a typed confirmation. Non-interactive callers must pass the exact phrase. */
export async function confirmPhrase(
  io: CliIo,
  phrase: string,
  provided: string | undefined,
): Promise<void> {
  if (provided !== undefined) {
    if (provided.trim().toLowerCase() !== phrase) {
      throw new CareerPilotError(
        'VALIDATION',
        `Confirmation did not match. Type exactly: ${phrase}`,
      );
    }
    return;
  }
  if (!io.interactive) {
    throw new CareerPilotError(
      'NOT_INTERACTIVE',
      `This needs a typed confirmation. Run it in a terminal, or pass --confirm "${phrase}".`,
    );
  }
  const answer = await io.ask(`Type "${phrase}" to continue: `);
  if (answer.toLowerCase() !== phrase) {
    throw new CareerPilotError('VALIDATION', 'Confirmation did not match. Nothing was changed.');
  }
}
