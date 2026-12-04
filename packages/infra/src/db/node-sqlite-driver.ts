import { backup as sqliteBackup, DatabaseSync, type StatementSync } from 'node:sqlite';
import {
  BaseDriver,
  type OpenOptions,
  type SqlRow,
  type SqlStatement,
  type SqlValue,
} from './driver.js';

class NodeSqliteStatement implements SqlStatement {
  constructor(private readonly stmt: StatementSync) {}

  run(...params: SqlValue[]) {
    const result = this.stmt.run(...params);
    return { changes: Number(result.changes) };
  }

  get(...params: SqlValue[]): SqlRow | undefined {
    const row = this.stmt.get(...params);
    return row === undefined ? undefined : { ...row };
  }

  all(...params: SqlValue[]): SqlRow[] {
    return this.stmt.all(...params).map((row) => ({ ...row }));
  }
}

/** Driver backed by Node's built-in `node:sqlite` (no native compilation needed). */
export class NodeSqliteDriver extends BaseDriver {
  readonly name = 'node:sqlite' as const;
  readonly path: string;
  private readonly db: DatabaseSync;

  constructor(path: string, options: OpenOptions = {}) {
    super();
    this.path = path;
    this.db = new DatabaseSync(path, {
      readOnly: options.readOnly ?? false,
      enableForeignKeyConstraints: true,
    });
  }

  get isOpen(): boolean {
    return this.db.isOpen;
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  prepare(sql: string): SqlStatement {
    return new NodeSqliteStatement(this.db.prepare(sql));
  }

  async backup(destPath: string): Promise<void> {
    await sqliteBackup(this.db, destPath);
  }

  close(): void {
    if (this.db.isOpen) this.db.close();
  }
}
