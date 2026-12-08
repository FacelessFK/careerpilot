import { existsSync } from 'node:fs';
import {
  CareerPilotError,
  EvidenceService,
  ProfileService,
  WorkspaceService,
  type CareerStore,
} from '@careerpilot/core';
import { createEvidenceStore } from './db/evidence-repository.js';
import { createWorkspaceStore } from './db/workspace-repository.js';
import { ResumeImportRepository, ScanRepository } from './db/intelligence-repository.js';
import type { SqlDriver } from './db/driver.js';
import { driverFromEnv, openDriver } from './db/open.js';
import { migrate, migrationStatus } from './db/migrations.js';
import { createSqlStore } from './db/repositories.js';
import {
  dataPaths,
  makePrivateFile,
  prepareDataDir,
  resolveDataDir,
  type DataPaths,
} from './paths.js';
import { sha256Hasher, systemClock, uuidGenerator } from './system.js';
import type { DriverName } from './db/driver.js';

export interface OpenCareerPilotOptions {
  /** Data directory. Defaults to CAREERPILOT_HOME or the OS default. */
  dataDir?: string;
  driver?: DriverName;
  /** Create and migrate the data directory if needed (setup). Otherwise it must exist. */
  create?: boolean;
  /** Source checkout root; data directories inside it are refused. */
  appRoot?: string;
}

export interface CareerPilotContext {
  paths: DataPaths;
  db: SqlDriver;
  store: CareerStore;
  service: ProfileService;
  evidence: EvidenceService;
  scans: ScanRepository;
  imports: ResumeImportRepository;
  workspace: WorkspaceService;
  close(): void;
}

/**
 * Opens the user's CareerPilot data. Existing databases are migrated forward automatically
 * (updates never overwrite user data; migrations only add or transform).
 */
export function openCareerPilot(options: OpenCareerPilotOptions = {}): CareerPilotContext {
  const root = options.dataDir ?? resolveDataDir();
  const paths = dataPaths(root);
  if (!options.create && !existsSync(paths.database)) {
    throw new CareerPilotError(
      'INVALID_STATE',
      `No CareerPilot data found at ${root}. Run "npm run setup" (or "careerpilot setup") first.`,
    );
  }
  prepareDataDir(root, options.appRoot);
  const db = openDriver(options.driver ?? driverFromEnv(), paths.database);
  try {
    migrate(db);
    makePrivateFile(paths.database);
  } catch (error) {
    db.close();
    throw error;
  }
  const store = createSqlStore(db);
  const service = new ProfileService({
    store,
    clock: systemClock,
    ids: uuidGenerator,
    hasher: sha256Hasher,
  });
  const evidence = new EvidenceService({
    store: createEvidenceStore(db),
    clock: systemClock,
    ids: uuidGenerator,
    hasher: sha256Hasher,
  });
  const workspace = new WorkspaceService({
    store: createWorkspaceStore(db),
    clock: systemClock,
    ids: uuidGenerator,
    hasher: sha256Hasher,
    profile: service,
    evidence,
  });
  return {
    paths,
    db,
    store,
    service,
    evidence,
    scans: new ScanRepository(db),
    imports: new ResumeImportRepository(db),
    workspace,
    close: () => db.close(),
  };
}

export { migrationStatus };
