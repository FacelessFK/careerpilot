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
- CareerPilot cannot write prose itself, so tools that "generate" content are split into a context read and a validated save: for example `get_tailoring_context` + `save_resume_draft`, `get_learning_context` + `save_learning_topic`, and `propose_evidence` for host-extracted evidence. Saved items are always unapproved.
- No tool can approve, submit or send anything. Approval happens only in the interactive CLI.
- Work-eligibility details are not returned to the host by default; tools return eligibility results and reasons.
- Daily AI work is read from a local pending-task queue with `get_pending_tasks`.
