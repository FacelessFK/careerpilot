/**
 * A small synchronous SQLite driver interface. The domain core never sees it; repositories in
 * this package are written against it so the underlying library can be swapped
 * (`node:sqlite` by default, `better-sqlite3` as a fallback) without touching the core.
 *
 * Only positional `?` parameters are used, which both drivers support identically.
 */
export type SqlValue = string | number | bigint | null | Uint8Array;
export type SqlRow = Record<string, SqlValue>;

export interface RunResult {
  changes: number;
}

export interface SqlStatement {
  run(...params: SqlValue[]): RunResult;
  get(...params: SqlValue[]): SqlRow | undefined;
  all(...params: SqlValue[]): SqlRow[];
}

export type DriverName = 'node:sqlite' | 'better-sqlite3';
export const DRIVER_NAMES: readonly DriverName[] = ['node:sqlite', 'better-sqlite3'];

export interface OpenOptions {
  readOnly?: boolean;
}

export interface SqlDriver {
  readonly name: DriverName;
  readonly path: string;
  readonly isOpen: boolean;
  readonly inTransaction: boolean;
  exec(sql: string): void;
  prepare(sql: string): SqlStatement;
  run(sql: string, ...params: SqlValue[]): RunResult;
  get(sql: string, ...params: SqlValue[]): SqlRow | undefined;
  all(sql: string, ...params: SqlValue[]): SqlRow[];
  /**
   * Runs fn in a transaction (BEGIN IMMEDIATE). Nested calls use savepoints, so an inner
   * failure rolls back only the inner work if the outer code catches it.
   * fn must be synchronous; returning a promise is rejected.
   */
  transaction<T>(fn: () => T): T;
  /** Writes a consistent online copy of the database to destPath. */
  backup(destPath: string): Promise<void>;
  close(): void;
}

/** Shared transaction and convenience logic for driver implementations. */
export abstract class BaseDriver implements SqlDriver {
  abstract readonly name: DriverName;
  abstract readonly path: string;
  abstract readonly isOpen: boolean;
  abstract exec(sql: string): void;
  abstract prepare(sql: string): SqlStatement;
  abstract backup(destPath: string): Promise<void>;
  abstract close(): void;

  private depth = 0;

  get inTransaction(): boolean {
    return this.depth > 0;
  }

  run(sql: string, ...params: SqlValue[]): RunResult {
    return this.prepare(sql).run(...params);
  }

  get(sql: string, ...params: SqlValue[]): SqlRow | undefined {
    return this.prepare(sql).get(...params);
  }

  all(sql: string, ...params: SqlValue[]): SqlRow[] {
    return this.prepare(sql).all(...params);
  }

  transaction<T>(fn: () => T): T {
    const savepoint = `cp_sp_${this.depth}`;
    if (this.depth === 0) this.exec('BEGIN IMMEDIATE');
    else this.exec(`SAVEPOINT ${savepoint}`);
    this.depth++;
    try {
      const result = fn();
      if (result instanceof Promise) {
        throw new TypeError('transaction() callbacks must be synchronous');
      }
      this.depth--;
      if (this.depth === 0) this.exec('COMMIT');
      else this.exec(`RELEASE ${savepoint}`);
      return result;
    } catch (error) {
      this.depth--;
      if (this.depth === 0) {
        this.exec('ROLLBACK');
      } else {
        this.exec(`ROLLBACK TO ${savepoint}`);
        this.exec(`RELEASE ${savepoint}`);
      }
      throw error;
    }
  }
}
