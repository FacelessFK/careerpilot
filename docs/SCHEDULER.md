# Scheduler and daily workflows

## Product goal

CareerPilot should support a daily job discovery report and a daily learning recommendation without requiring a paid model API.

## Do not assume unattended AI execution

The fact that a user has a Claude or ChatGPT subscription does not automatically mean a third-party application may invoke that subscription unattended. Before implementing scheduled AI reasoning:
1. inspect current official documentation for the relevant AI host;
2. verify supported CLI/headless/scheduled execution modes;
3. verify the authentication method and subscription terms;
4. verify that automation is permitted;
5. document any plan limitations.

Do not reverse engineer clients, automate browser login, proxy subscription requests, or bypass rate limits. Do not use paid model APIs, the Anthropic API, the OpenAI API or the OpenAI Agents API.

### Findings from official docs (checked 2026-12-04)
- Claude Code cloud scheduled tasks are available on Pro, Max, Ultra, Team and Enterprise plans, but run on cloud infrastructure with a fresh clone and no access to local files. They cannot serve CareerPilot's local data.
- Claude Code Desktop local scheduled tasks run on the user's machine with local files and configured MCP servers, only while the app is open and the computer is awake. The docs do not state which plans include them. Do not assume a Claude Pro account has them; verify on the actual account before documenting them.
- Claude Cowork scheduled tasks are on all paid plans, but local-folder tasks ("Require this computer") are only offered to organizations with computer access turned on.
- `claude -p` signed in with a Claude plan draws from that plan's usage limits; `--bare` mode needs an API key. CareerPilot does not launch the user's AI CLI.
- `codex exec` can reuse a ChatGPT sign-in, but OpenAI documents API keys as the default for automation and ChatGPT-managed auth as an advanced option for trusted runners. CareerPilot does not launch it.
- ChatGPT desktop app scheduled tasks can run in a local project while the app is running; MCP use inside them is not documented. Treat as unverified.

## Safe design

Split the workflow into:
1. **Deterministic collection:** permitted public job sources can be checked by a local scheduler without a model.
2. **Queue:** new/changed jobs and learning inputs are stored locally.
3. **AI analysis:** run only through an officially supported host integration.
4. **Report:** save locally and optionally notify the user.

If unattended AI-host execution is unsupported, the scheduler should prepare a pending task and notify/remind the user to open Claude Code/Codex and run it. Do not pretend the AI analysis happened.

The local pending-task queue is the default for every user. Deduplication, storage and eligibility checks run without any AI.

## Implementation and timing
- Phase 4 (v0.4, first public release): `careerpilot collect`, installed into the OS scheduler (launchd on macOS, systemd user timer on Linux, Task Scheduler on Windows) by `careerpilot schedule enable`; configurable time and timezone; pause/resume; run history and errors; deterministic daily report; pending AI-task queue.
- Phase 6 (v1.0): missed-run catch-up, optional notifications, and documentation of AI-host scheduling only where verified on real accounts.

## Local vs cloud

A local scheduler can access local profile data and user-approved project folders when the computer is on. A cloud scheduler cannot be assumed to access local files. Cloud execution must not be required for core features.

## Daily workflows

### Daily job report
- check approved sources;
- identify new/changed listings;
- apply country, remote, sponsorship, relocation, and contract-type rules;
- deduplicate;
- rank with explanations;
- queue resume-tailoring suggestions for review.

### Daily learning brief
- compare recent relevant job requirements with approved candidate skills;
- identify the highest-value gap;
- provide one focused topic, practical exercise, and sources;
- record progress and avoid unnecessary repetition.

## Controls
- explicit timezone;
- schedule time configurable;
- pause/resume;
- run history and errors;
- rate limits per source;
- notification opt-in;
- no application submission or outbound messaging.

## Scheduler security and reliability

**Privileges.** Runs as the current user only; `schedule enable` refuses to run as root/administrator.
- macOS: per-user LaunchAgent (`~/Library/LaunchAgents/com.careerpilot.collect.<id>.plist`), loaded into the user's GUI domain. Never a LaunchDaemon.
- Linux: systemd user service + timer in `~/.config/systemd/user`; user crontab as fallback. Lingering is not turned on, so runs happen only while the user is logged in.
- Windows: Task Scheduler task registered for the current user, "run only when user is logged on", standard privileges, no stored password.

`<id>` is a short hash of the data directory, so two data directories get separate entries.

**Safe execution.**
- Command = absolute `process.execPath` (Node) + absolute CareerPilot entry script + fixed arguments `collect --scheduled`. No shell, no user-supplied strings in the command.
- Definitions are generated per format with proper escaping: plist XML `ProgramArguments` array; systemd `ExecStart` quoting; Windows task XML imported via `schtasks /Create /XML` rather than a `/TR` command string.
- All process spawning uses argument arrays (`execFile`/`spawn` without `shell: true`).
- Paths must be absolute, exist, be owned by the user and not be world-writable.
- Generator tests cover paths with spaces, quotes, `%`, `&`, `$`, backslashes and Persian characters.

**Reliable enable/disable.**
- `enable` and `disable` are idempotent. After each, CareerPilot queries the OS (`launchctl print`, `systemctl --user is-enabled`/`list-timers`, `schtasks /Query`) and only then records the new state.
- `schedule status` and `doctor` compare the database with the OS entry and report drift; `schedule repair` regenerates a stale entry, for example after a Node upgrade moves `node`.
- Pause keeps the OS entry and makes the run exit immediately; disable removes it.
- A lock file prevents overlapping runs; a stale lock older than the run timeout is cleared and logged.
- CI tests enable/status/disable on each OS where the runner allows it; generator output is snapshot-tested everywhere.

**Time zones.**
- The user's IANA timezone is stored explicitly at setup, and the OS fires the run at local wall-clock time.
- Every timestamp is stored in UTC ISO 8601 and shown in the user's timezone.
- Each run records the local date it covers; a second run for the same date (for example on a DST change) exits as a no-op. Missed days are caught up from Phase 6.

**Execution logs.**
- Run history in the database: start and end (UTC), timezone, local date, trigger (scheduled/manual), status, per-source counts, error codes.
- Detailed logs as JSON lines under the data directory, user-only permissions, rotated after 30 days or 10 MB, no personal data.
