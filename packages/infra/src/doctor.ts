import { accessSync, constants, existsSync } from 'node:fs';
import { delimiter, join } from 'node:path';
import { isSupportedNodeVersion, MIN_NODE_VERSION } from '@careerpilot/core';
import { openDriver, driverFromEnv } from './db/open.js';
import { migrationStatus } from './db/migrations.js';
import type { DriverName } from './db/driver.js';
import { isBetterSqlite3Available } from './db/better-sqlite3-driver.js';
import { foreignKeyProblems, integrityProblems } from './lifecycle/tables.js';
import { dataPaths, findEnclosingGitRoot, isInside, permissionBits } from './paths.js';
import { createSqlStore } from './db/repositories.js';

export type CheckStatus = 'ok' | 'warn' | 'fail' | 'info';

export interface DoctorCheck {
  id: string;
  title: string;
  status: CheckStatus;
  detail: string;
  fix?: string;
}

export interface DoctorOptions {
  dataDir: string;
  appRoot: string;
  nodeVersion?: string;
  driver?: DriverName;
  env?: NodeJS.ProcessEnv;
  platform?: NodeJS.Platform;
  /** Absolute path of the CLI entry script used by MCP clients. */
  entryScript: string;
}

/** Finds an executable on PATH without running it or using a shell. */
export function findOnPath(
  command: string,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform,
): string | undefined {
  const dirs = (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter(Boolean);
  const exts =
    platform === 'win32'
      ? (env['PATHEXT'] ?? '.EXE;.CMD;.BAT;.COM').split(';').filter(Boolean)
      : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const candidate = join(dir, command + ext.toLowerCase());
      const upper = join(dir, command + ext);
      for (const c of platform === 'win32' ? [candidate, upper] : [candidate]) {
        try {
          accessSync(c, platform === 'win32' ? constants.F_OK : constants.X_OK);
          return c;
        } catch {
          // keep looking
        }
      }
    }
  }
  return undefined;
}

/** Runs read-only health checks. Never modifies data. */
export function runDoctor(options: DoctorOptions): DoctorCheck[] {
  const checks: DoctorCheck[] = [];
  const nodeVersion = options.nodeVersion ?? process.version;
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const paths = dataPaths(options.dataDir);

  checks.push(
    isSupportedNodeVersion(nodeVersion)
      ? {
          id: 'node',
          title: 'Node.js version',
          status: 'ok',
          detail: `${nodeVersion} (minimum ${MIN_NODE_VERSION})`,
        }
      : {
          id: 'node',
          title: 'Node.js version',
          status: 'fail',
          detail: `${nodeVersion} is older than the minimum ${MIN_NODE_VERSION}`,
          fix: `Install Node.js ${MIN_NODE_VERSION} or later (current LTS 24.x or 26.x) from https://nodejs.org`,
        },
  );

  let driver: DriverName;
  try {
    driver = options.driver ?? driverFromEnv(env);
    if (driver === 'better-sqlite3' && !isBetterSqlite3Available()) {
      checks.push({
        id: 'driver',
        title: 'SQLite driver',
        status: 'fail',
        detail: 'better-sqlite3 is selected but not installed',
        fix: 'Run "npm install better-sqlite3 --no-save" or unset CAREERPILOT_SQLITE_DRIVER',
      });
      return checks;
    }
    checks.push({ id: 'driver', title: 'SQLite driver', status: 'ok', detail: driver });
  } catch (error) {
    checks.push({
      id: 'driver',
      title: 'SQLite driver',
      status: 'fail',
      detail: (error as Error).message,
    });
    return checks;
  }

  if (!existsSync(paths.root)) {
    checks.push({
      id: 'data-dir',
      title: 'Data directory',
      status: 'fail',
      detail: `${paths.root} does not exist`,
      fix: 'Run "npm run setup"',
    });
    return checks;
  }
  if (isInside(options.appRoot, paths.root)) {
    checks.push({
      id: 'data-dir',
      title: 'Data directory',
      status: 'fail',
      detail: `${paths.root} is inside the CareerPilot source folder`,
      fix: 'Point CAREERPILOT_HOME outside the repository and restore from an export',
    });
  } else {
    checks.push({ id: 'data-dir', title: 'Data directory', status: 'ok', detail: paths.root });
  }
  const gitRoot = findEnclosingGitRoot(paths.root);
  if (gitRoot) {
    checks.push({
      id: 'data-dir-git',
      title: 'Data outside Git',
      status: 'warn',
      detail: `The data directory is inside a Git working tree (${gitRoot})`,
      fix: 'Move it outside any repository so personal data is never committed',
    });
  }
  try {
    accessSync(paths.root, constants.W_OK);
  } catch {
    checks.push({
      id: 'data-dir-writable',
      title: 'Data directory writable',
      status: 'fail',
      detail: paths.root,
    });
  }
  const bits = existsSync(paths.root) ? permissionBits(paths.root) : undefined;
  if (bits !== undefined) {
    checks.push(
      (bits & 0o077) === 0
        ? {
            id: 'permissions',
            title: 'Data permissions',
            status: 'ok',
            detail: `folder mode ${bits.toString(8)}`,
          }
        : {
            id: 'permissions',
            title: 'Data permissions',
            status: 'warn',
            detail: `folder mode ${bits.toString(8)} lets other users read your data`,
            fix: `chmod 700 "${paths.root}"`,
          },
    );
  }

  if (!existsSync(paths.database)) {
    checks.push({
      id: 'database',
      title: 'Database',
      status: 'fail',
      detail: 'careerpilot.db is missing',
      fix: 'Run "npm run setup"',
    });
    return checks;
  }
  try {
    const db = openDriver(driver, paths.database, { readOnly: true });
    try {
      const problems = [...integrityProblems(db), ...foreignKeyProblems(db)];
      checks.push(
        problems.length === 0
          ? {
              id: 'database',
              title: 'Database integrity',
              status: 'ok',
              detail: 'integrity and foreign keys ok',
            }
          : {
              id: 'database',
              title: 'Database integrity',
              status: 'fail',
              detail: problems.slice(0, 5).join('; '),
              fix: 'Restore the latest backup with "careerpilot restore <file>"',
            },
      );
      const status = migrationStatus(db);
      if (status.newerThanApp) {
        checks.push({
          id: 'schema',
          title: 'Schema version',
          status: 'fail',
          detail: `database v${status.current} is newer than this CareerPilot (v${status.latest})`,
          fix: 'Update CareerPilot: git pull, npm install, npm run setup',
        });
      } else if (status.modified.length) {
        checks.push({
          id: 'schema',
          title: 'Schema version',
          status: 'fail',
          detail: `migration files changed after being applied: ${status.modified.join(', ')}`,
          fix: 'Restore the original migration files (git checkout packages/infra/migrations)',
        });
      } else if (status.pending.length) {
        checks.push({
          id: 'schema',
          title: 'Schema version',
          status: 'warn',
          detail: `v${status.current}; ${status.pending.length} migration(s) pending`,
          fix: 'Run "npm run setup" (or any careerpilot command) to apply them',
        });
      } else {
        checks.push({
          id: 'schema',
          title: 'Schema version',
          status: 'ok',
          detail: `v${status.current} (latest)`,
        });
      }
      if (!status.newerThanApp && status.pending.length === 0) {
        const store = createSqlStore(db);
        const profile = store.profile.get();
        checks.push(
          profile
            ? {
                id: 'profile',
                title: 'Candidate profile',
                status: 'ok',
                detail: `version ${profile.version}`,
              }
            : {
                id: 'profile',
                title: 'Candidate profile',
                status: 'warn',
                detail: 'no profile yet',
                fix: 'careerpilot profile set --name "Your Name"',
              },
        );
        const missing = store.projectFolders.list().filter((p) => !existsSync(p.path));
        if (missing.length) {
          checks.push({
            id: 'projects',
            title: 'Registered project folders',
            status: 'warn',
            detail: `missing: ${missing.map((m) => m.name).join(', ')}`,
            fix: 'careerpilot projects remove <name>',
          });
        }
      }
    } finally {
      db.close();
    }
  } catch (error) {
    checks.push({
      id: 'database',
      title: 'Database',
      status: 'fail',
      detail: (error as Error).message,
    });
  }

  checks.push(
    existsSync(options.entryScript)
      ? { id: 'mcp-entry', title: 'MCP server entry', status: 'ok', detail: options.entryScript }
      : {
          id: 'mcp-entry',
          title: 'MCP server entry',
          status: 'fail',
          detail: `${options.entryScript} is missing`,
          fix: 'Run "npm run build"',
        },
  );
  const claude = findOnPath('claude', env, platform);
  checks.push({
    id: 'claude-code',
    title: 'Claude Code CLI',
    status: 'info',
    detail: claude ? `found at ${claude}` : 'not found on PATH (optional)',
    ...(claude ? {} : { fix: 'Install Claude Code, then run "careerpilot mcp install claude"' }),
  });
  const codex = findOnPath('codex', env, platform);
  checks.push({
    id: 'codex',
    title: 'OpenAI Codex CLI',
    status: 'info',
    detail: codex ? `found at ${codex}` : 'not found on PATH (optional)',
    ...(codex ? {} : { fix: 'Install Codex, then run "careerpilot mcp install codex"' }),
  });
  checks.push({
    id: 'encryption',
    title: 'Encryption at rest',
    status: 'info',
    detail:
      'CareerPilot relies on OS disk encryption. Turn on BitLocker (Windows), FileVault (macOS) or LUKS (Linux).',
  });
  return checks;
}
