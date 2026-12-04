import { CareerPilotError } from '@careerpilot/core';
import { BetterSqlite3Driver } from './better-sqlite3-driver.js';
import { DRIVER_NAMES, type DriverName, type OpenOptions, type SqlDriver } from './driver.js';
import { NodeSqliteDriver } from './node-sqlite-driver.js';

/** Environment variable that selects the SQLite driver. Defaults to node:sqlite. */
export const DRIVER_ENV = 'CAREERPILOT_SQLITE_DRIVER';

export function driverFromEnv(env: NodeJS.ProcessEnv = process.env): DriverName {
  const value = env[DRIVER_ENV]?.trim();
  if (!value) return 'node:sqlite';
  if ((DRIVER_NAMES as readonly string[]).includes(value)) return value as DriverName;
  throw new CareerPilotError(
    'ENVIRONMENT',
    `${DRIVER_ENV} must be one of: ${DRIVER_NAMES.join(', ')} (got "${value}")`,
  );
}

/** Opens a SQLite database with CareerPilot's connection settings. */
export function openDriver(name: DriverName, path: string, options: OpenOptions = {}): SqlDriver {
  const driver =
    name === 'better-sqlite3'
      ? new BetterSqlite3Driver(path, options)
      : new NodeSqliteDriver(path, options);
  try {
    driver.exec('PRAGMA foreign_keys = ON');
    driver.exec('PRAGMA busy_timeout = 5000');
    if (!options.readOnly) {
      // WAL gives safe concurrent reads (CLI + MCP server) with one writer.
      driver.exec('PRAGMA journal_mode = WAL');
      driver.exec('PRAGMA synchronous = NORMAL');
    }
  } catch (error) {
    driver.close();
    throw error;
  }
  return driver;
}
