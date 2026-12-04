import type { Command } from 'commander';
import { CareerPilotError } from '@careerpilot/core';
import {
  AGENT_INSTRUCTIONS,
  CLAUDE_DENY_RULES,
  CODEX_RULES,
  claudeMcpAddArgs,
  codexMcpAddArgs,
  codexTomlSnippet,
  displayCommand,
  installClaudeCode,
  installCodex,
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

export function codexInstructions(io: CliIo): string {
  const launch = mcpLaunch(ENTRY_SCRIPT, dataDirFor(io));
  return [
    'OpenAI Codex: register CareerPilot (writes ~/.codex/config.toml) with:',
    '',
    '  ' + displayCommand('codex', codexMcpAddArgs(launch)),
    '',
    'Then run "codex mcp get careerpilot" or /mcp inside Codex to check it.',
    'The Codex CLI, IDE extension and desktop app share this configuration.',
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
    .option('--toml', 'print only the Codex config.toml entry')
    .action((o: { json?: boolean; toml?: boolean }) => {
      const launch = mcpLaunch(ENTRY_SCRIPT, dataDirFor(io));
      if (o.json) return io.out(mcpJsonSnippet(launch));
      if (o.toml) return io.out(codexTomlSnippet(launch).trimEnd());
      io.out(
        [
          claudeInstructions(io),
          '',
          'Or add this to a project .mcp.json:',
          mcpJsonSnippet(launch),
          '',
          codexInstructions(io),
          '',
          'Or add this to ~/.codex/config.toml:',
          codexTomlSnippet(launch).trimEnd(),
          '',
          'Note: whatever CareerPilot returns through MCP (your profile, approved evidence, and project details you chose to share) is sent by the host to its provider under the provider terms.',
        ].join('\n'),
      );
    });

  mcp
    .command('install <host>')
    .description('Register CareerPilot with an AI host. Supported: claude, codex')
    .option('--scope <scope>', 'Claude Code scope: user, local or project', 'user')
    .option('--dry-run', 'print the command without running it')
    .action(async (host: string, o: { scope: string; dryRun?: boolean }) => {
      const launch = mcpLaunch(ENTRY_SCRIPT, dataDirFor(io));
      if (host === 'codex') {
        const args = codexMcpAddArgs(launch);
        if (o.dryRun) return io.out(displayCommand('codex', args));
        const result = await installCodex(launch);
        io.out(result.stdout.trim() || 'Registered CareerPilot with OpenAI Codex.');
        io.out('Check it with: codex mcp get careerpilot');
        io.out('Optional guard: run "careerpilot mcp instructions --codex-rules" for Codex rules.');
        return;
      }
      if (host !== 'claude')
        throw new CareerPilotError(
          'VALIDATION',
          `Unsupported host "${host}". Supported: claude, codex`,
        );
      if (!['user', 'local', 'project'].includes(o.scope))
        throw new CareerPilotError('VALIDATION', 'Scope must be user, local or project');
      const args = claudeMcpAddArgs(launch, o.scope as ClaudeScope);
      if (o.dryRun) return io.out(displayCommand('claude', args));
      const result = await installClaudeCode(launch, o.scope as ClaudeScope);
      io.out(result.stdout.trim() || 'Registered CareerPilot with Claude Code.');
      io.out('Check it with: claude mcp get careerpilot');
    });

  mcp
    .command('instructions')
    .description(
      'Print agent rules for CLAUDE.md / AGENTS.md, Claude Code deny rules and Codex rules',
    )
    .option('--json', 'print the deny rules as Claude Code settings JSON')
    .option('--codex-rules', 'print Codex rules for ~/.codex/rules/careerpilot.rules')
    .action((o: { json?: boolean; codexRules?: boolean }) => {
      if (o.json) return io.out(json({ permissions: { deny: CLAUDE_DENY_RULES } }));
      if (o.codexRules) return io.out(CODEX_RULES.trimEnd());
      io.out(AGENT_INSTRUCTIONS);
      io.out(
        'Suggested Claude Code deny rules (add to ~/.claude/settings.json under "permissions.deny"):',
      );
      for (const r of CLAUDE_DENY_RULES) io.out(`  ${r}`);
      io.out('');
      io.out(
        'For OpenAI Codex, save the output of "careerpilot mcp instructions --codex-rules" as ~/.codex/rules/careerpilot.rules.',
      );
    });
}
