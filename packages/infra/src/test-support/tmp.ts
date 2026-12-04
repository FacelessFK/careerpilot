import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { isBetterSqlite3Available } from '../db/better-sqlite3-driver.js';
import type { DriverName } from '../db/driver.js';

/** Creates a temporary directory (with a space and Persian letters, to catch quoting bugs). */
export function tempDir(prefix = 'cp test پوشه '): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

/**
 * Drivers to run contract tests against. node:sqlite always; better-sqlite3 when installed.
 * Set CAREERPILOT_TEST_BETTER_SQLITE3=1 (as the dedicated CI job does) to fail if it is missing.
 */
export function testDrivers(): DriverName[] {
  const required = process.env['CAREERPILOT_TEST_BETTER_SQLITE3'] === '1';
  if (required && !isBetterSqlite3Available()) {
    throw new Error('CAREERPILOT_TEST_BETTER_SQLITE3=1 but better-sqlite3 is not installed');
  }
  return isBetterSqlite3Available() ? ['node:sqlite', 'better-sqlite3'] : ['node:sqlite'];
}
