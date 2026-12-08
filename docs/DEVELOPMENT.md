# Development

## Layout

```text
packages/
  core/    pure TypeScript domain: schemas, profile service, en/fa text, skills, countries, dates.
           No Node.js APIs and no imports from infra or cli (enforced by ESLint).
  infra/   Node adapters: SQLite drivers, migrations (infra/migrations/*.sql), repositories,
           data directory, backup/export/restore/delete, project path policy, doctor, host setup.
  cli/     the careerpilot command (commander) and the MCP stdio server.
scripts/   check-node.mjs (runs before build), smoke.mjs (end-to-end test), clean.mjs.
```

The core defines ports (`CareerStore`, `Clock`, `IdGenerator`, `Hasher`); infra implements them. The same profile-service contract suite (`packages/core/src/test-support/service-contract.ts`) runs against an in-memory store and against SQLite on every available driver.

## Scripts

| Script | What it does |
|---|---|
| `npm run build` | `tsc -b` of all packages into `packages/*/dist`. |
| `npm run typecheck` | Type-checks sources and tests of every package (workspace imports resolve to sources through the `source` export condition, so no build is needed). |
| `npm run lint` / `npm run format` / `npm run format:check` | ESLint (type-aware, strict) and Prettier. Markdown is excluded from Prettier to keep the spec's authored formatting. |
| `npm test` | Vitest: unit, integration, CLI and MCP tests. |
| `npm run smoke` | Runs the built CLI as a user would (setup, doctor, bilingual text, project registry, scan preview, consented scan, evidence listing, the review guard, resume import, export, restore) in a throwaway `CAREERPILOT_HOME`, checks that the MCP server writes only JSON-RPC to stdout, then performs a real MCP stdio handshake. |
| `npm run check` | format:check, lint, typecheck, build, test. Run before every commit. |

## Database drivers

`packages/infra/src/db/driver.ts` defines a small synchronous `SqlDriver` interface (exec, prepare, run, get, all, transaction with savepoints, backup, close). Two implementations:

- `node:sqlite` (default): built into Node.js; a release candidate from 24.15.0. No native compilation.
- `better-sqlite3` (fallback): not a dependency. Install it with `npm install better-sqlite3 --no-save` and select it with `CAREERPILOT_SQLITE_DRIVER=better-sqlite3`.

`packages/infra/src/db/driver-contract.test.ts` runs against every installed driver. Set `CAREERPILOT_TEST_BETTER_SQLITE3=1` to make the suite fail if better-sqlite3 is missing (the dedicated CI job does).

## Migrations

Plain SQL files in `packages/infra/migrations/NNNN_name.sql`, numbered contiguously from 0001. Never edit a migration that has shipped; add a new one. Each migration runs in its own transaction and is recorded with a SHA-256 checksum (line endings normalized). Tables use `STRICT` mode and CHECK constraints for enumerations.

## Tests that guard product rules

- `packages/cli/src/mcp/server.test.ts`: only the documented tools exist, the only write tools are `propose_evidence`, `add_job_posting`, `propose_resume_draft` and `propose_cover_letter_draft`, no tool is named like an approve/submit/send/delete/export/fetch/save action, calling every read tool leaves the stored data byte-for-byte unchanged, and no tool output contains work-eligibility fields.
- `packages/cli/src/mcp/server-evidence.test.ts`: unshared projects return nothing, sharing levels control excerpts, there is no scan/read/approve tool, host proposals stay `proposed`, unknown fields (such as a status) are rejected, and the pending-proposal cap holds.
- `packages/cli/src/mcp/server-workspace.test.ts` (v0.3): job postings only from text, labelled untrusted; the tailoring context and version tools leave out unshared project facts; host drafts are stored only as drafts with a `created by host` event; drafts that invent numbers, technologies or skills, or cite unshared evidence, store nothing; copied fields such as the employer cannot be set; a cover-letter sentence cannot claim a job technology about the candidate.
- `packages/cli/src/phase3.test.ts` (v0.3): job intake (text, file, terminal paste, local/private URLs refused); master and tailored drafts; `resume review` refuses without a TTY and inside AI agent shells and approves only with the typed code; final export only after approval; a profile change after approval turns exports back into drafts; rejection and reopen history; Persian PDF refused without the experimental flag.
- `packages/core/src/workspace/workspace.test.ts` (v0.3): every check (numbers, technologies, Persian digits, wrong position, unapproved skills, stale or disagreeing translations, English/Persian counterparts), approval conditions (TTY, no host markers, code, hash, no errors), immutability, export state and job analysis in English and Persian.
- `packages/infra/src/db/workspace-repository.test.ts` (v0.3): stored versions cannot be changed, version history cannot be changed or deleted, the database refuses approvals by a host, migration from v0.2 data.
- `packages/infra/src/jobs/jobs.test.ts` (v0.3): URL intake refuses credentials, non-http schemes, private and loopback addresses (also after a redirect), oversized pages and too many redirects; JSON-LD job data is preferred.
- `packages/infra/src/render/render.test.ts` (v0.3): DOCX and PDF round trips through the importers, right-to-left DOCX markup, reproducible bytes, draft marking, no overwrite, the WinAnsi check for English PDF, and bidirectional ordering for the Persian PDF spike.
- `packages/cli/src/phase2.test.ts`: scans need typed consent and change nothing in the project; `review` refuses without a TTY and inside AI host shells, approves only with the typed code, and logs every decision.
- `packages/infra/src/scan/scan.test.ts`: exclusions and their reasons, limits, symlinks, root replacement, secret rules beating `.gitignore` negation, traversal, files changed after the preview, and git repositories with malicious hooks, `core.fsmonitor`, pager, filters, textconv and credential helpers (nothing runs, nothing is written).
- `packages/infra/src/documents/documents.test.ts`: zip bombs, too many entries, DOCTYPE, mismatched file types, invalid UTF-8, oversized files, scanned and damaged PDFs.
- `packages/infra/src/db/evidence-repository.test.ts`: the audit table refuses UPDATE and DELETE, and the database refuses approvals by any actor other than `user_cli`.
- `packages/infra/src/codex-host.test.ts` (only with `CAREERPILOT_TEST_CODEX` set to a Codex CLI or its `bin/codex.js`): `codex mcp add`/`get` round-trip, the printed `config.toml` entry, and the Codex rules via `codex execpolicy check`, all with a throwaway `CODEX_HOME`.
- `packages/infra/src/db/migrations.test.ts`: no table has a column that could hold passport, national ID, visa, permit, citizenship or birth-date data.
- `packages/core/src/sensitive.test.ts`: identity and immigration document fields and numbers are rejected.
- `packages/infra/src/project-policy.test.ts`: roots, home, data directory, credential folders and symlinks to them cannot be registered.
- `packages/infra/src/lifecycle/lifecycle.test.ts`: restore keeps a safety copy, migrates older exports forward, and refuses newer, tampered or path-traversing archives without touching current data.

## CI

`.github/workflows/ci.yml` runs on every push and pull request:
- 9 jobs: Windows, macOS and Linux × Node 24.15.0, latest 24.x, latest 26.x. Each does a clean clone, `npm install`, format check, lint, type check, build, tests, `npm run setup` (non-interactive), `careerpilot doctor` and the smoke test, with a data directory path that contains a space.
- 3 jobs: the better-sqlite3 driver on each OS (contract tests on both drivers, and the smoke test with better-sqlite3 active).
- 3 jobs: Codex MCP configuration on each OS, against a pinned Codex CLI (0.174.0) installed outside the repository with `--ignore-scripts`. Config commands only: no sign-in and no model calls.

Actions are pinned to commit SHAs and the workflow has read-only permissions.

## Tooling versions

TypeScript is pinned to 6.0.x because typescript-eslint does not support TypeScript 7 yet. Node.js 24.15.0 is the minimum (`engines` plus `.npmrc` `engine-strict=true`, and `scripts/check-node.mjs` in setup).
