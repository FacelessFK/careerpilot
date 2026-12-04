import type { Command } from 'commander';
import { basename } from 'node:path';
import { homedir } from 'node:os';
import { resolveProjectPath } from '@careerpilot/infra';
import { withContext } from '../context.js';
import { json, shortId } from '../format.js';
import type { CliIo } from '../io.js';
import { localeOption } from './shared.js';

export function registerProjectCommands(program: Command, io: CliIo): void {
  const projects = program
    .command('projects')
    .description('Register local project folders for future analysis (nothing is scanned in v0.1)');

  projects
    .command('add <path>')
    .description('Register a folder. This records your consent only; no files are read.')
    .option('--name <name>', 'short name (default: folder name)')
    .option('--description <text>', 'what the project is')
    .option('--locale <locale>', 'language of --description')
    .action(async (path: string, o: { name?: string; description?: string; locale?: string }) =>
      withContext(io, ({ service, paths, db }) =>
        db.transaction(() => {
          const resolved = resolveProjectPath(path, {
            home: io.env['HOME'] ?? io.env['USERPROFILE'] ?? homedir(),
            dataDir: paths.root,
          });
          const project = service.registerProjectFolder(
            { name: o.name ?? basename(resolved.path), path: resolved.path },
            resolved,
          );
          if (o.description) {
            service.setText({
              entityType: 'project_folder',
              entityId: project.id,
              field: 'description',
              locale: localeOption(o.locale, service.getProfile()?.defaultLocale),
              text: o.description,
            });
          }
          io.out(
            `Registered "${project.name}" (${project.path}). Nothing was scanned; scanning arrives in v0.2 and always asks first.`,
          );
        }),
      ),
    );

  projects
    .command('list')
    .option('--json', 'machine-readable output')
    .action(async (o: { json?: boolean }) =>
      withContext(io, ({ service }) => {
        const list = service.listProjectFolders();
        if (o.json) return io.out(json(list));
        if (!list.length) return io.out('No project folders registered.');
        for (const p of list) io.out(`${shortId(p.id)}  ${p.name.padEnd(20)} ${p.path}`);
      }),
    );

  projects
    .command('remove <nameOrId>')
    .description('Unregister a folder. The folder and its files are not touched.')
    .action(async (nameOrId: string) =>
      withContext(io, ({ service }) => {
        const match = service
          .listProjectFolders()
          .find((p) => p.id.startsWith(nameOrId) && nameOrId.length >= 4);
        const removed = service.unregisterProjectFolder(match?.id ?? nameOrId);
        io.out(`Unregistered "${removed.name}". Your files were not touched.`);
      }),
    );
}
