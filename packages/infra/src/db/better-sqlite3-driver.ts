import { createRequire } from 'node:module';
import { CareerPilotError } from '@careerpilot/core';
import {
  BaseDriver,
  type OpenOptions,
  type SqlRow,
  type SqlStatement,
  type SqlValue,
} from './driver.js';

/** The subset of the better-sqlite3 API we use. Declared locally so it stays an optional dependency. */
interface BetterStatement {
  run(...params: SqlValue[]): { changes: number | bigint };
  get(...params: SqlValue[]): unknown;
  all(...params: SqlValue[]): unknown[];
}
interface BetterDatabase {
  readonly open: boolean;
  exec(sql: string): unknown;
  prepare(sql: string): BetterStatement;
  pragma(sql: string): unknown;
  backup(destination: string): Promise<unknown>;
  close(): unknown;
}
type BetterConstructor = new (
  path: string,
  options?: { readonly?: boolean; fileMustExist?: boolean },
) => BetterDatabase;

let cached: BetterConstructor | undefined;

export function loadBetterSqlite3(): BetterConstructor {
  if (cached) return cached;
  const require = createRequire(import.meta.url);
  try {
    cached = require('better-sqlite3') as BetterConstructor;
    return cached;
  } catch (error) {
    throw new CareerPilotError(
      'ENVIRONMENT',
      'The better-sqlite3 driver is not installed. Run "npm install better-sqlite3 --no-save" or use the default node:sqlite driver.',
      [(error as Error).message],
    );
  }
}

export function isBetterSqlite3Available(): boolean {
  try {
    loadBetterSqlite3();
    return true;
  } catch {
    return false;
  }
}

class BetterStatementAdapter implements SqlStatement {
  constructor(private readonly stmt: BetterStatement) {}

  run(...params: SqlValue[]) {
    return { changes: Number(this.stmt.run(...params).changes) };
  }

  get(...params: SqlValue[]): SqlRow | undefined {
    return this.stmt.get(...params) as SqlRow | undefined;
  }

  all(...params: SqlValue[]): SqlRow[] {
    return this.stmt.all(...params) as SqlRow[];
  }
}

/** Optional fallback driver backed by the `better-sqlite3` native module. */
export class BetterSqlite3Driver extends BaseDriver {
  readonly name = 'better-sqlite3' as const;
  readonly path: string;
  private readonly db: BetterDatabase;

  constructor(path: string, options: OpenOptions = {}) {
    super();
    const Database = loadBetterSqlite3();
    this.path = path;
    this.db = new Database(path, { readonly: options.readOnly ?? false });
    this.db.pragma('foreign_keys = ON');
  }

  get isOpen(): boolean {
    return this.db.open;
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  prepare(sql: string): SqlStatement {
    return new BetterStatementAdapter(this.db.prepare(sql));
  }

  async backup(destPath: string): Promise<void> {
    await this.db.backup(destPath);
  }

  close(): void {
    if (this.db.open) this.db.close();
  }
}
