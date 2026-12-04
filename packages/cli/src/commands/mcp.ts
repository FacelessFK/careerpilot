import type { Command } from 'commander';
import { CareerPilotError } from '@careerpilot/core';
import {
  AGENT_INSTRUCTIONS,
  CLAUDE_DENY_RULES,
  claudeMcpAddArgs,
  displayCommand,
  installClaudeCode,
  mcpJsonSnippet,
  mcpLaunch,
  type ClaudeScope,
} from '@careerpilot/infra';
import { ENTRY_SCRIPT } from '../app-paths.js';
import { dataDirFor } from '../context.js';
import { json } from '../format.js';
import type { CliIo } from '../io.js';
import { runStdioServer } from '../mcp/stdio.js';

export function claudeInstructions(io: CliIo): string {
  const launch = mcpLaunch(ENTRY_SCRIPT, dataDirFor(io));
  return [
    'Claude Code: register CareerPilot (user scope) with:',
    '',
    '  ' + displayCommand('claude', claudeMcpAddArgs(launch, 'user')),
    '',
    'Then run "claude mcp get careerpilot" or /mcp inside Claude Code to check it.',
  ].join('\n');
}

export function registerMcpCommands(program: Command, io: CliIo): void {
  const mcp = program
    .command('mcp')
    .description('Start the MCP stdio server (used by Claude Code and other MCP hosts)')
    .action(async () => {
      await runStdioServer(io);
    });

  mcp
    .command('config')
    .description('Print how to connect an AI host to CareerPilot')
    .option('--json', 'print only the .mcp.json entry')
    .action((o: { json?: boolean }) => {
      const launch = mcpLaunch(ENTRY_SCRIPT, dataDirFor(io));
      if (o.json) return io.out(mcpJsonSnippet(launch));
      io.out(
        [
          claudeInstructions(io),
          '',
          'Or add this to a project .mcp.json:',
          mcpJsonSnippet(launch),
          '',
          'OpenAI Codex support is verified and documented in v0.2.',
          '',
          'Note: when you ask your AI host to read your profile, the host may send that content to its provider under its own terms.',
        ].join('\n'),
      );
    });

  mcp
    .command('install <host>')
    .description('Register CareerPilot with an AI host. Supported: claude')
    .option('--scope <scope>', 'Claude Code scope: user, local or project', 'user')
    .option('--dry-run', 'print the command without running it')
    .action(async (host: string, o: { scope: string; dryRun?: boolean }) => {
      if (host !== 'claude')
        throw new CareerPilotError(
          'VALIDATION',
          `Unsupported host "${host}". Supported in v0.1: claude`,
        );
      if (!['user', 'local', 'project'].includes(o.scope))
        throw new CareerPilotError('VALIDATION', 'Scope must be user, local or project');
      const launch = mcpLaunch(ENTRY_SCRIPT, dataDirFor(io));
      const args = claudeMcpAddArgs(launch, o.scope as ClaudeScope);
      if (o.dryRun) return io.out(displayCommand('claude', args));
      const result = await installClaudeCode(launch, o.scope as ClaudeScope);
      io.out(result.stdout.trim() || 'Registered CareerPilot with Claude Code.');
      io.out('Check it with: claude mcp get careerpilot');
    });

  mcp
    .command('instructions')
    .description('Print agent rules for CLAUDE.md / AGENTS.md and Claude Code deny rules')
    .option('--json', 'print the deny rules as Claude Code settings JSON')
    .action((o: { json?: boolean }) => {
      if (o.json) return io.out(json({ permissions: { deny: CLAUDE_DENY_RULES } }));
      io.out(AGENT_INSTRUCTIONS);
      io.out(
        'Suggested Claude Code deny rules (add to ~/.claude/settings.json under "permissions.deny"):',
      );
      for (const r of CLAUDE_DENY_RULES) io.out(`  ${r}`);
    });
}
