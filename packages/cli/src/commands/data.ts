import type { Command } from 'commander';
import { resolve } from 'node:path';

import {
  createBackup,
  dataPaths,
  DELETE_CONFIRMATION,
  deleteData,
  driverFromEnv,
  findEnclosingGitRoot,
  inspectRestoreSource,
  listBackups,
  migrationStatus,
  planDelete,
  restoreData,
  writeExport,
} from '@careerpilot/infra';
import { confirmPhrase, dataDirFor, withContext } from '../context.js';
import { bytes, json } from '../format.js';
import type { CliIo } from '../io.js';

export const RESTORE_CONFIRMATION = 'replace my careerpilot data';

export function registerDataCommands(program: Command, io: CliIo): void {
  program
    .command('status')
    .description('Show where your data lives and what it contains')
    .option('--json', 'machine-readable output')
    .action(async (o: { json?: boolean }) =>
      withContext(io, ({ service, paths, db }) => {
        const status = migrationStatus(db);
        const info = {
          dataDir: paths.root,
          database: paths.database,
          driver: db.name,
          schemaVersion: status.current,
          profile: service.getProfile()
            ? `version ${service.getProfile()?.version}`
            : 'not created',
          experiences: service.listExperiences().length,
          education: service.listEducation().length,
          skills: service.listSkills().length,
          languages: service.listLanguages().length,
          achievements: service.listAchievements().length,
          projectFolders: service.listProjectFolders().length,
          staleTranslations: service.listTexts().filter((t) => t.stale).length,
          backups: listBackups(paths).length,
        };
        if (o.json) return io.out(json(info));
        io.out(
          Object.entries(info)
            .map(([k, v]) => `${k.padEnd(18)} ${String(v)}`)
            .join('\n'),
        );
      }),
    );

  program
    .command('backup')
    .description('Write a consistent copy of the database to the backups folder')
    .option('--list', 'list existing backups instead')
    .action(async (o: { list?: boolean }) =>
      withContext(io, async ({ db, paths }) => {
        if (o.list) {
          const list = listBackups(paths);
          if (!list.length) return io.out('No backups yet.');
          for (const b of list) io.out(`${b.createdAt}  ${bytes(b.bytes).padStart(9)}  ${b.path}`);
          return;
        }
        const b = await createBackup(db, paths);
        io.out(`Backup written: ${b.path} (${bytes(b.bytes)})`);
      }),
    );

  program
    .command('export')
    .description('Export all your data and documents as a versioned .zip bundle')
    .option('--output <file>', 'where to write the .zip (default: <data dir>/exports/)')
    .action(async (o: { output?: string }) =>
      withContext(io, ({ db, paths }) => {
        const out = o.output ? resolve(o.output) : undefined;
        const result = writeExport(db, paths, out);
        io.out(
          `Export written: ${result.path} (${bytes(result.bytes)}, schema v${result.manifest.schemaVersion})`,
        );
        const git = findEnclosingGitRoot(result.path);
        if (git)
          io.err(
            `Warning: ${result.path} is inside a Git repository (${git}). Do not commit it; it holds personal data.`,
          );
      }),
    );

  program
    .command('restore <file>')
    .description(
      'Replace your data with a backup (.db) or export (.zip). Your current data is backed up first.',
    )
    .option('--confirm <phrase>', `non-interactive confirmation: "${RESTORE_CONFIRMATION}"`)
    .action(async (file: string, o: { confirm?: string }) => {
      const paths = dataPaths(dataDirFor(io));
      const driver = driverFromEnv(io.env);
      const source = resolve(file);
      const summary = inspectRestoreSource(source, driver);
      io.out(`Restoring from ${summary.kind === 'export' ? 'export' : 'backup'}: ${source}`);
      io.out(
        `  schema version ${summary.schemaVersion}${summary.createdAt ? `, created ${summary.createdAt}` : ''}`,
      );
      for (const [table, n] of Object.entries(summary.tables))
        if (n > 0) io.out(`  ${table}: ${n}`);
      if (summary.documents) io.out(`  documents: ${summary.documents}`);
      io.out(
        `This replaces the data in ${paths.root}. A safety backup of the current data is made first.`,
      );
      await confirmPhrase(io, RESTORE_CONFIRMATION, o.confirm);
      const result = await restoreData(source, { paths, driver });
      io.out(`Restored. Schema is now v${result.schemaVersionAfter}.`);
      if (result.preRestoreBackup)
        io.out(`Your previous data was saved to ${result.preRestoreBackup}`);
    });

  program
    .command('delete')
    .description(
      'Permanently delete your CareerPilot data folder (your project folders are never touched)',
    )
    .option('--keep-backups', 'keep the backups folder')
    .option('--confirm <phrase>', `non-interactive confirmation: "${DELETE_CONFIRMATION}"`)
    .action(async (o: { keepBackups?: boolean; confirm?: string }) => {
      const paths = dataPaths(dataDirFor(io));
      const plan = planDelete(paths, o.keepBackups ?? false);
      if (!plan.entries.length) {
        io.out(`Nothing to delete in ${paths.root}.`);
        return;
      }
      io.out(`This permanently deletes from ${plan.root}:`);
      for (const e of plan.entries)
        io.out(`  ${e.kind === 'folder' ? '[folder]' : '[file]  '} ${e.path} (${bytes(e.bytes)})`);
      io.out(
        `Total: ${bytes(plan.totalBytes)}. Registered project folders are not touched. Export first if you may want this data back.`,
      );
      await confirmPhrase(io, DELETE_CONFIRMATION, o.confirm);
      deleteData(plan);
      io.out('Deleted.');
    });
}
