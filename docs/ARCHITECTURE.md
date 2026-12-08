# Architecture

Revised 2026-12-04 after the plan review. This is the approved direction pending final sign-off of the implementation plan.

## 1. Guiding approach

Build a modular monolith. No microservices and no mandatory cloud infrastructure. The domain core is independent of the AI host, the database driver and the user interface.

Stack:
- TypeScript (strict) on Node.js LTS, minimum 24.15.0.
- SQLite behind an independent driver adapter (section 4).
- Official MCP TypeScript SDK, stdio transport.
- Zod schemas at every boundary.
- A CLI for setup, review, approvals and daily operations.
- Desktop UI later, reusing the same core.

## 2. Packages

npm workspaces:
- `packages/core`: pure TypeScript domain logic with no IO. Profile, evidence, projects policy, jobs, eligibility, matching, companies, resume, applications, learning, scheduler and i18n.
- `packages/infra`: Node adapters. SQLite driver and repositories, migrations, backup/export/restore/delete, safe scanner, job source connectors, document import/export, OS scheduler installers, notifications, host setup helpers.
- `packages/cli`: the `careerpilot` binary, including `careerpilot mcp`, which starts the stdio MCP server.

A lint rule enforces that `core` imports nothing from `infra` or `cli`, and no `node:*` module or Node global.

Project intelligence (v0.2) is split the same way:
- `core/analysis`: pure analysis of file paths and text already read (manifests, imports, configs, README, git summary) into findings with basis and confidence, and the evidence proposals made from them.
- `core/evidence`: the evidence bank service (propose, edit, approve, reject, reopen, apply) and its rules; `core/resume`: parsing extracted resume text into proposals.
- `infra/scan`: the only code that touches project folders: preview (directory listings and ignore files), the guarded file reader, the jailed git reader, and excerpt verification for host proposals.
- `infra/documents`: resume file extraction (text, DOCX, PDF) with size and archive limits.
- `cli`: consent prompts, `careerpilot review` with its terminal checks, and the MCP tools with sharing levels.

```text
User
 |-- CLI (setup, review, approvals) / future desktop UI
 |-- AI host: Claude Code / Codex
          |
          | MCP stdio, plain tool calls
          v
CareerPilot (packages/cli -> packages/infra -> packages/core)
 |-- Candidate Profile (en/fa)
 |-- Project Registry + Safe Scanner
 |-- Evidence Bank
 |-- Job Sources + Normalization (terms-reviewed connectors)
 |-- Company Watchlist
 |-- Eligibility Gate & Matching
 |-- Resume Workspace + Document Renderers
 |-- Application Tracker + Approval Queue
 |-- Learning Engine
 |-- Collector + Pending-Task Queue
          |
          v
Local SQLite database + local files (outside the repository)
```

## 3. Data ownership

Personal data lives in an OS-appropriate application data directory, overridable with `CAREERPILOT_HOME`. One data directory holds exactly one candidate profile. The database, resumes, generated documents and private paths are never committed. Backup, export, restore and delete are documented. Encryption at rest relies on OS disk encryption in the first releases, and the docs say so.

## 4. Database adapter

- The core depends only on repository interfaces.
- `packages/infra` defines a small synchronous `SqlDriver` interface (open, exec, prepare, run, get, all, transaction, backup, close).
- The default driver is the built-in `node:sqlite`, which is a release candidate from Node 24.15.0. It needs no native compilation, which keeps Windows installs simple.
- A `better-sqlite3` driver can be swapped in without changing the core. A driver contract test suite runs against `node:sqlite` on every CI run, and against `better-sqlite3` in a separate CI job, so the fallback stays real.
- Migrations are plain SQL files, versioned and tested from an empty database and from each previous release.

## 5. AI host boundary

CareerPilot does not implement a model and does not call any model API. The user's official AI host calls CareerPilot's MCP tools. Provider-specific setup lives in adapters and documentation. User data stays readable and exportable without any AI host.

Content-generating work is split into a context read and a validated save:
1. The host calls a context tool (for example `get_tailoring_context`).
2. The host drafts the content.
3. The host calls a save tool (for example `propose_resume_draft`) with a claim-to-evidence map. CareerPilot rejects claims without approved evidence and stores the draft as unapproved.

Eligibility facts proposed by the host must quote a snippet that CareerPilot finds in the stored job text.

MCP rules:
- Core workflows use plain MCP tool calls only. MCP prompts, resources, elicitation and host-specific features are optional extras, never required.
- No generic filesystem, shell or HTTP tool.
- No MCP tool can approve, submit or send anything.
- External text in tool results is labelled as untrusted.
- Work-eligibility details are not returned to the host by default; the host receives eligibility results and reasons.
- stdout carries only MCP protocol traffic; logs go to stderr.

## 6. Approvals

Approvals are granted only by the user, outside autonomous AI execution:
- MCP tools can create items only in proposed or pending states.
- Approval happens in `careerpilot review`, which requires an interactive terminal and a per-item typed confirmation, and shows exact content, destination and attachments.
- Each approval stores the approved content hash; any later edit returns the item to `proposed`.
- Every decision is written to an append-only audit table (`evidence_events`); the database refuses updates or deletes there, and only the `user_cli` actor may record approvals, rejections, edits, reopens and applies.
- Approval is a user-operated step outside the AI agent's tool workflow. No MCP tool approves, submits, sends or applies (enforced by a test), and agents are never given an approval tool.
- `careerpilot review` also refuses inside detected AI host shells, asks for a typed code per item, and logs every approval in `careerpilot review --history` (the daily report will list them once it exists).
- CareerPilot never sends or submits anything itself, so approval only unlocks export.
- Limitation: local software cannot guarantee protection against a sufficiently privileged process running as the same user, such as an agent with unrestricted shell access. Full rules: `SECURITY_AND_PRIVACY.md`, "Approval security boundary".

## 7. Job-source boundary

Each connector records source name and URL, retrieval timestamp, job identifier if available, raw source reference or normalized evidence, source confidence, and terms/access constraints.

No connector is built before a terms-of-service review is recorded in `docs/sources/<source>.md` (terms URL, robots policy, permitted use, rate limit, attribution, review date, decision). A connector without an approved review cannot be enabled. Official employer career pages and permitted public ATS feeds come first. Never bypass authentication, CAPTCHA, robots policies, rate limits, geographic blocks or other access controls.

## 8. Scheduler boundary

The scheduler is independent of AI providers.
- `careerpilot collect` runs deterministic collection: fetch enabled sources, normalize, deduplicate, apply the eligibility gate, store, build the deterministic daily report and enqueue AI tasks.
- It is triggered by the OS scheduler (a per-user LaunchAgent on macOS, a systemd user timer on Linux, a current-user Task Scheduler task on Windows), installed only when the user runs `careerpilot schedule enable`. It runs as the current user without elevation, with an absolute Node path, an absolute script path and a fixed argument array, never through a shell. Details: `SECURITY_AND_PRIVACY.md` ("Scheduler security") and `SCHEDULER.md`.
- `enable` and `disable` are idempotent and verified against the OS afterwards. `careerpilot schedule status` and `doctor` report drift between the database and the OS entry; `schedule repair` rewrites a stale entry (for example after a Node upgrade changes its path).
- A lock file prevents overlapping runs. Each run records start and end in UTC plus the user's IANA timezone and the local date it covers, so DST changes cannot cause a double run for the same day.
- AI analysis goes into a local pending-task queue. The user opens Claude Code or Codex and asks it to process pending tasks through MCP. CareerPilot never reports AI analysis that has not happened.
- AI-host scheduling is documented only where verified for the user's actual account and plan, and is never required.
- A cloud process is never assumed to have access to local data.

## 9. Multilingual documents

- Facts are stored once with language-neutral values (dates, numbers, names, technologies) and per-locale text (`en`, `fa`).
- Each translation records the hash of the text it was made from; when the source changes, the translation is marked stale.
- A consistency check compares numbers, dates, employers and technologies across locales before a version can be approved.
- Resumes are built as a renderer-independent document model with a locale and a direction (LTR or RTL). Renderers: Markdown, DOCX (bidi-aware) and PDF.
- Persian PDF needs Arabic-script shaping and bidi reordering; this is a Phase 3 spike, and DOCX is the supported Persian format until it lands. Jalali dates are rendered with the built-in `Intl` Persian calendar.

## 10. Security boundaries

- Local-only by default; no telemetry or synchronization.
- Explicit project allowlist; preview, then typed consent per scan; read-only scanner that only reads previewed files; secret exclusions; no symlinks followed; hardened git metadata reads with isomorphic-git (the git binary is never run, so no hooks, fsmonitor, filters, credential helpers or network).
- Scan permission is separate from AI sharing: per-project sharing level, `none` by default.
- Minimal work-eligibility data; never passport numbers, national IDs or immigration documents.
- No automatic application submission or outbound messages.
- External content treated as untrusted.
- Human review for resume claims, evidence and job eligibility.

## 11. Deployment and distribution

Install from a public GitHub repository with `git clone`, `npm install` and `npm run setup`. CI tests clean installs on Windows, macOS and Linux from Phase 1. Updates (`git pull`, `npm install`, migrations) never overwrite user data. Packaged releases may follow after v1.0.
