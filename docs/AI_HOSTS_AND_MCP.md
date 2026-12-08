# AI hosts, subscriptions, and MCP

## Goal

Users should be able to use CareerPilot with an AI product they already pay for, without purchasing a separate CareerPilot model API.

## Initial integration targets

1. Claude Code, using its official documented MCP support and the user's normal account/authentication.
2. OpenAI Codex, using its official documented MCP support and the user's normal account/authentication.

Other ChatGPT surfaces should be considered only if they officially support the required local tool workflow. Do not imply that every ChatGPT plan or app can connect to an arbitrary local MCP server.

## Important distinction

CareerPilot is a tool provider and local data layer; it is not the AI model. The AI host performs reasoning and may send prompt context to its provider according to that provider's policies and user settings.

## Rules

- Use official documented clients and authentication only.
- Do not ask users to paste provider API keys.
- Do not embed OAuth flows or store provider credentials.
- Do not proxy subscription traffic or bypass plan limits.
- Verify current docs and terms before implementing non-interactive or scheduled host execution.
- If unattended subscription-based execution is not officially supported, use a manual-run queue or reminder.
- Keep the data and domain layer provider-independent.

## MCP design

Tools should be narrow and explicit, for example:
- `get_candidate_profile`
- `update_candidate_profile`
- `register_project_folder`
- `preview_project_scan`
- `scan_registered_project`
- `get_skill_evidence`
- `search_jobs`
- `evaluate_job`
- `get_company_watchlist`
- `add_company`
- `tailor_resume`
- `create_cover_letter`
- `save_application`
- `get_learning_plan`
- `generate_daily_report`

Do not expose a generic unrestricted filesystem or shell tool. Validate inputs and return concise structured results with provenance.

## Compatibility rules (2026-12-04)

- Core workflows must work through ordinary MCP tool calls in both Claude Code and Codex. MCP prompts, resources, elicitation and host-specific features are optional extras and never required.
- Setup: Claude Code uses `claude mcp add` or `.mcp.json`; Codex uses `codex mcp add` or `[mcp_servers.careerpilot]` in `~/.codex/config.toml`, which the Codex CLI, IDE extension and ChatGPT desktop app share. ChatGPT web is out of scope because it only uses remote MCP through plugins.
- CareerPilot cannot write prose itself, so tools that "generate" content are split into a context read and a validated save: for example `get_tailoring_context` + `propose_resume_draft`, `get_learning_context` + `save_learning_topic`, and `propose_evidence` for host-extracted evidence. Saved items are always unapproved.
- No tool can approve, submit or send anything. Approval happens only in the interactive CLI.
- Work-eligibility details are not returned to the host by default; tools return eligibility results and reasons.
- Daily AI work is read from a local pending-task queue with `get_pending_tasks`.

## What is implemented (v0.2)

### Tools

| Tool | Kind | Returns |
| --- | --- | --- |
| `get_careerpilot_status` | read | version, schema, capabilities, which tools write |
| `get_candidate_profile` | read | profile in the requested locale |
| `get_job_preferences` | read | preferences; eligibility only as "configured or not" |
| `list_project_folders` | read | names, scan dates and sharing level; the path only for shared projects |
| `list_profile_translations` | read | translation status per field |
| `get_project_summary` | read | the stored scan summary, at the project's sharing level |
| `get_skill_evidence` | read | evidence items (approved by default) and the per-skill summary |
| `propose_evidence` | write (proposals only) | adds one `proposed` item for the user to review |

There is no MCP tool that scans a project, reads arbitrary files, runs commands, approves, rejects, edits, deletes or restores. Scanning and approval happen only in the user's own terminal (see `docs/SECURITY_AND_PRIVACY.md`).

### What reaches the AI provider

Permission to scan a project locally is not permission to show it to an AI host. Each project has an AI sharing level, set with `careerpilot projects share <project> none|summary|excerpts`:

- `none` (default): hosts see the project's name and scan date only. Evidence from it is left out of `get_skill_evidence` and counted in `hiddenBecauseNotShared`.
- `summary`: detected languages, technologies, practices, their file paths, counts and git statistics. No file contents.
- `excerpts`: the summary plus the short excerpts (at most 300 characters each) stored as evidence, and git remote URLs with credentials removed. Full files are never returned.

Every result that carries profile or project data includes a `disclosure` field saying the content is now in the host's context and may be sent to its provider, and that excerpts are untrusted text. `careerpilot projects share` and `careerpilot mcp config` print the same warning to the user.

### `propose_evidence`

The host can suggest evidence it found while helping the user. CareerPilot never trusts the claim itself:

- If the host cites a project file and the project is shared at the `excerpts` level, CareerPilot opens the file (only if the latest scan included it, with the same containment and secret checks as the scanner) and checks that the excerpt, at least 20 characters, really appears there. Only yes or no and a line number go back to the host. Verified items are stored as `inferred`, confidence at most `medium`.
- At `summary` or `none`, nothing is checked: answering "is this text in the file?" would let a host probe file contents the user did not agree to share. The 20-character minimum and the 200-proposal cap limit probing at the `excerpts` level too.
- Anything else is stored as `unsupported` with `low` confidence, and its description is prefixed "AI host statement:". Approving an unsupported item requires a note from the user.
- At most 200 host proposals can wait for review at once.
- Unknown fields are rejected (strict input schema), so a host cannot set status, basis or approval fields.

## Setting up OpenAI Codex (v0.2)

Verified against the official Codex documentation on 2026-12-04 ([MCP](https://learn.chatgpt.com/docs/extend/mcp.md?surface=cli), [config file](https://learn.chatgpt.com/docs/config-file/environment-variables), [rules](https://learn.chatgpt.com/docs/agent-configuration/rules.md)) and against Codex CLI 0.174.0.

```
careerpilot mcp install codex            # runs: codex mcp add careerpilot --env CAREERPILOT_HOME=... -- <node> <bin.js> mcp
careerpilot mcp install codex --dry-run  # prints that command instead
careerpilot mcp config --toml            # prints the [mcp_servers.careerpilot] table for ~/.codex/config.toml
codex mcp get careerpilot                # check the registration
```

- Codex stores MCP servers in `~/.codex/config.toml` (or `$CODEX_HOME/config.toml`). The Codex CLI, the IDE extension and the desktop app share that file. A project-level `.codex/config.toml` only applies to projects the user marked as trusted, so CareerPilot registers at user level.
- Authentication: Codex uses the user's own ChatGPT sign-in (or their own API key, if they chose that in Codex). CareerPilot never sees, asks for or stores either. Registering the MCP server does not need a sign-in.
- Tool approval: CareerPilot leaves Codex's tool approval settings at their defaults and never asks the user to auto-approve its tools. The read tools are annotated read-only; `propose_evidence` is not.
- On Windows, when `codex` on PATH is a `.cmd` shim, CareerPilot will not run it (that would need a shell) and asks the user to run the printed command instead.
- Optional guard: `careerpilot mcp instructions --codex-rules` prints Codex rules (save as `~/.codex/rules/careerpilot.rules`) that mark `careerpilot review|delete|restore` and the `npm run careerpilot -- ...` forms as `forbidden`. Codex rules are experimental and are an extra layer only; the real boundary is that `careerpilot review` itself refuses to run without a human terminal.

### What was tested and what was not

Tested (automated, `packages/infra/src/codex-host.test.ts`, run in CI on Linux, macOS and Windows with Codex CLI 0.174.0 and a throwaway `CODEX_HOME`):

- `codex mcp add` with CareerPilot's exact arguments, including paths with spaces, quotes and Persian letters, and `codex mcp get careerpilot --json` reading back the same command, arguments and environment.
- The `config.toml` snippet printed by `careerpilot mcp config --toml` is read by Codex as the same server.
- `codex execpolicy check` parses the CareerPilot rules and returns `forbidden` for review, delete and restore, and nothing for ordinary commands.
- The MCP server itself is tested with the official MCP SDK client over stdio on all three operating systems (`npm run smoke`).

Not verified, because it needs a signed-in Codex session, which this development environment does not have:

- Codex actually starting the server and listing or calling its tools in a live session (`/mcp` inside Codex).
- How Codex prompts for approval of `propose_evidence` in practice.
- The environment variables Codex sets for commands it runs. CareerPilot blocks review when it sees `CODEX_SANDBOX`, `CODEX_SANDBOX_NETWORK_DISABLED`, `CODEX_THREAD_ID` or `CODEX_CI`; these names come from the Codex 0.174.0 binary, not from documentation or a live session. Review is blocked without a TTY anyway, so this is a second layer.
