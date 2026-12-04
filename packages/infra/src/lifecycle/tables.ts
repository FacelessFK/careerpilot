import type { SqlDriver, SqlRow } from '../db/driver.js';

/** User data tables in creation order (parents before children). */
export function userTables(db: SqlDriver): string[] {
  return db
    .all(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'schema_migrations' ORDER BY rowid",
    )
    .map((r) => String(r['name']));
}

export function tableColumns(db: SqlDriver, table: string): string[] {
  return db.all(`PRAGMA table_info(${quoteIdent(table)})`).map((r) => String(r['name']));
}

export function dumpTable(db: SqlDriver, table: string): SqlRow[] {
  return db.all(`SELECT * FROM ${quoteIdent(table)} ORDER BY rowid`);
}

export function countRows(db: SqlDriver, table: string): number {
  return Number(db.get(`SELECT count(*) AS n FROM ${quoteIdent(table)}`)?.['n'] ?? 0);
}

export function quoteIdent(name: string): string {
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`Invalid identifier: ${name}`);
  return `"${name}"`;
}

export function integrityProblems(db: SqlDriver): string[] {
  const rows = db.all('PRAGMA integrity_check');
  const messages = rows.map((r) => String(Object.values(r)[0]));
  return messages.length === 1 && messages[0] === 'ok' ? [] : messages;
}

export function foreignKeyProblems(db: SqlDriver): string[] {
  return db
    .all('PRAGMA foreign_key_check')
    .map((r) => `${String(r['table'])} row ${String(r['rowid'])} -> ${String(r['parent'])}`);
}
