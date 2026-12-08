import { Command, CommanderError } from 'commander';
import { APP_VERSION, isCareerPilotError } from '@careerpilot/core';
import { EXIT_CODES } from './context.js';
import type { CliIo } from './io.js';
import { registerDataCommands } from './commands/data.js';
import { registerEvidenceCommands } from './commands/evidence.js';
import { registerMcpCommands } from './commands/mcp.js';
import { registerProfileCommands } from './commands/profile.js';
import { registerProjectCommands } from './commands/projects.js';
import { registerSettingsCommands } from './commands/settings.js';
import { registerSetupCommands } from './commands/setup.js';
import { registerWorkspaceCommands } from './commands/workspace.js';

export function buildProgram(io: CliIo): Command {
  const program = new Command('careerpilot')
    .description('Local-first career assistant. Your career, your AI, your computer.')
    .version(APP_VERSION, '-v, --version')
    .showHelpAfterError()
    .exitOverride()
    .configureOutput({
      writeOut: (s) => io.out(s.trimEnd()),
      writeErr: (s) => io.err(s.trimEnd()),
    });
  registerSetupCommands(program, io);
  registerProfileCommands(program, io);
  registerSettingsCommands(program, io);
  registerProjectCommands(program, io);
  registerEvidenceCommands(program, io);
  registerWorkspaceCommands(program, io);
  registerDataCommands(program, io);
  registerMcpCommands(program, io);
  const applyExitOverride = (cmd: Command) => {
    cmd.exitOverride();
    cmd.configureOutput({
      writeOut: (s) => io.out(s.trimEnd()),
      writeErr: (s) => io.err(s.trimEnd()),
    });
    cmd.commands.forEach(applyExitOverride);
  };
  program.commands.forEach(applyExitOverride);
  return program;
}

/** Runs the CLI with the given arguments (without "node" and the script). Returns an exit code. */
export async function runCli(argv: string[], io: CliIo): Promise<number> {
  const program = buildProgram(io);
  try {
    await program.parseAsync(argv, { from: 'user' });
    return 0;
  } catch (error) {
    if (error instanceof CommanderError) {
      return error.exitCode === 0 ||
        error.code === 'commander.helpDisplayed' ||
        error.code === 'commander.version'
        ? 0
        : 2;
    }
    if (isCareerPilotError(error)) {
      io.err(`Error: ${error.message}`);
      for (const d of error.details) if (!error.message.includes(d)) io.err(`  - ${d}`);
      return EXIT_CODES[error.code];
    }
    io.err(`Unexpected error: ${error instanceof Error ? error.message : String(error)}`);
    if (io.env['CAREERPILOT_DEBUG']) io.err(error instanceof Error ? (error.stack ?? '') : '');
    return 1;
  }
}
