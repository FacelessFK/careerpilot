# Roadmap and acceptance criteria

Revised 2026-12-04 after the plan review. A checkbox is ticked only when the item works, is tested and is documented. Phase 1 (v0.1) is complete and was accepted by the owner on 2026-12-04. Phase 2 (v0.2) is implemented on branch `claude/phase-2-project-intelligence`, passes CI on all three operating systems and awaits the owner's acceptance; nothing in Phases 3 to 7 is implemented yet.

## Releases

| Release | Phase | Audience | Theme |
|---|---|---|---|
| v0.1 | 1 | Internal | Local foundation, database and candidate profile |
| v0.2 | 2 | Internal | Project intelligence, repository scanning, evidence bank, resume import |
| v0.3 | 3 | Internal alpha | Resume workspace, tailoring, manual job intake (English and Persian) |
| v0.4 | 4 | **First public release** | Automated job discovery and daily local collection |
| v0.5 | 5 | Public | Application tracking and learning agent |
| v1.0 | 6 | Stable | Complete scheduling, notifications and stable distribution |
| Later | 7 | Public | Desktop UI |

The first public release (v0.4) must include:
1. Candidate profile and evidence-based skills.
2. Local repository analysis.
3. Resume import and tailored resume generation.
4. Manual job intake.
5. Basic automated job discovery.
6. Ten dynamically recommended Iranian companies with user-managed additions.
7. International eligibility filters: remote-country restrictions and verified visa sponsorship/relocation.
8. Full-time and contract employment filters.

## Phase 0 — feasibility and design
- [x] Inspect current official Claude Code, Codex, MCP and scheduler documentation (2026-12-04).
- [x] Confirm which host integrations can use the user's existing account without a paid model API (local MCP over stdio in Claude Code and Codex).
- [ ] Confirm legal/technical job-source options for target markets (a terms review per source happens before each connector is built, see Phase 4).
- [x] Evaluate `node:sqlite` and choose a Node.js minimum (24.15.0).
- [x] Plan approved by the owner (revision 3, 2026-12-04).

**Exit:** documented feasibility matrix and approved technical plan.

## Phase 1 — local foundation → v0.1 (complete, accepted 2026-12-04)
- [x] Repository scaffold, MIT licence, strict TypeScript, lint, format, tests.
- [x] GitHub Actions CI on Windows, macOS and Linux with Node 24.15.0, latest 24.x and latest 26.x. *All 12 jobs (9 matrix jobs plus 3 better-sqlite3 jobs) passed on commit 249bf09, 2026-12-04.*
- [x] Guided setup (`git clone`, `npm install`, `npm run setup`) and `careerpilot doctor`.
- [x] SQLite behind an independent driver adapter, with migrations and a driver contract test suite (`node:sqlite` default, `better-sqlite3` fallback, both tested).
- [x] Candidate profile CRUD with English and Persian text fields, including translation staleness.
- [x] Job preferences and minimal work-eligibility configuration (no identity or immigration documents).
- [x] Project folder registry (no scan yet).
- [x] Backup/export, restore and delete.
- [x] MCP stdio server with plain tools; Claude Code integration. *v0.1 tools are read-only; verified with `claude mcp add` and `claude mcp get` (status Connected).*
- [x] Clean-clone installation docs, tested on all three operating systems. *README, `docs/CLI.md` and `docs/DATA.md`; the CI jobs run a clean `npm ci`, `npm run setup`, `doctor` and an MCP handshake on Windows, macOS and Linux, all green on 249bf09.*

**Exit:** a new user can install, initialize, connect Claude Code and maintain a local profile.

## Phase 2 — project intelligence → v0.2
- [x] Safe scan preview and explicit consent. *`projects preview` reads directory listings and ignore files only; `projects scan` needs the typed phrase `scan <project>` per scan, bound to the preview hash.*
- [x] Read-only project scanner, secret exclusions, size/depth/byte limits, symlink jail. *Symlinks are never followed; every file is re-checked at read time; `.gitignore` and `.careerpilotignore` honoured; reports list every exclusion with its reason.*
- [x] Hardened read-only git metadata and project summaries. *isomorphic-git through a read-only jailed file layer; the git binary is never run. Languages, frameworks, dependencies, architecture, databases/infrastructure, testing, deployment and functionality, each with observed/inferred basis.*
- [x] Resume import (Markdown, DOCX, PDF text; English and Persian) into proposed evidence. *Scanned PDFs reported as unreadable; Persian PDFs marked partial; Jalali dates kept as text.*
- [x] Evidence bank and skill confidence. *Basis, confidence, status, source and excerpt per item; append-only audit trail; skills rated verified, supported or claimed.*
- [x] User approval/edit workflow in the interactive CLI only. *`careerpilot review`: TTY only, refuses inside AI host shells, typed code per approval, hash-bound. No MCP tool approves.*
- [x] Codex integration. *`careerpilot mcp install codex`, `mcp config --toml`, Codex rules; tested against Codex CLI 0.174.0 config commands. A live signed-in Codex session is not verified (see `docs/AI_HOSTS_AND_MCP.md`).*
- [x] AI sharing per project (`none` by default) with a disclosure on every MCP result that carries user data.
- [x] CI green on Windows, macOS and Linux for v0.2. *All 15 jobs (9 matrix jobs, 3 better-sqlite3 jobs, 3 Codex configuration jobs) passed on commit e4511a9, 2026-12-06: https://github.com/FacelessFK/careerpilot/actions/runs/47643892754*

**Exit:** user can inspect and approve evidence extracted from selected repositories and an imported resume.

## Phase 3 — resume workspace → v0.3 (internal alpha)
- [x] Bilingual master resume (English LTR, Persian RTL) from one set of facts. *`resume master`; facts are approved profile text and records plus approved, unchanged evidence.*
- [x] Cross-language consistency checks. *Profile texts (`resume check`), cited facts (stale or disagreeing translations) and English/Persian counterpart versions (same positions, skills, education, languages; same numbers and technologies per fact group). Approval is blocked by any error.*
- [x] Manual job intake (pasted text or URL). *Also saved files and a terminal paste. One URL fetched on request with public-address checks on every redirect; AI hosts can add text only. Rule-based requirement analysis in English and Persian.*
- [x] Tailored resume drafts with claim-to-evidence map and change summary. *Without AI (verbatim facts, reordered) or from an AI host through `propose_resume_draft`; every sentence cites facts and may contain only their numbers and technologies; drafts with errors are not stored.*
- [x] Cover letters. *Template without AI, or AI host drafts; job-only sentences cannot make claims about the candidate.*
- [x] Export: DOCX (English and Persian), Markdown, PDF (English); Persian PDF spike. *Persian PDF stays experimental and never final: text extraction order is wrong; see `docs/spikes/PERSIAN_PDF.md`.*
- [x] Version history. *Immutable versions, append-only history, `resume diff`, `resume history`.*
- [x] Interactive review and approval before any export is final. *`resume review`: TTY only, refuses inside AI agent shells, typed code, hash-bound, re-checked; unapproved or changed versions export as DRAFT.*
- [ ] CI green on Windows, macOS and Linux for v0.3. *Not run yet: the branch has not been pushed. Locally on Linux, `npm run check` and `npm run smoke` pass on Node 24.15.0, 24.23.0 and 26.14.0 (271 tests), the better-sqlite3 tests and smoke pass (301 tests), and the Codex rules pass `codex execpolicy check` (Codex CLI 0.174.0), 2026-12-08.*

Not in v0.3: work-location eligibility in job fit (Phase 4), meaning-level claim checks (the user's review remains the final check), a live Claude Code or Codex session drafting a resume end to end.

**Exit:** user can produce a truthful, reviewable tailored resume in English and Persian.

## Phase 4 — job discovery → v0.4 (first public release)
- [ ] Terms-of-service review recorded for every source before its connector is built.
- [ ] Permitted source connectors (official career pages and public ATS feeds first).
- [ ] Ten-company Iran watchlist: dynamic recommendations with sources and user confirmation.
- [ ] User-managed company list (add, remove, pin, mute).
- [ ] Worldwide international discovery.
- [ ] Remote country eligibility; unverified regions stay `needs_verification`.
- [ ] Sponsorship/relocation verification with evidence.
- [ ] Full-time/contract filters.
- [ ] Deduplication, freshness, provenance (source URL, timestamps, evidence).
- [ ] Explainable ranking with separate dimensions.
- [ ] Basic daily collection through the OS scheduler (launchd, systemd user timer, Windows Task Scheduler), with pause/resume and run history.
- [ ] Deterministic daily report and a local pending-task queue for AI analysis.
- [ ] Public release checklist: install tested on three OSes, README, privacy disclosure, known limitations.

**Exit:** a daily local run, with no AI involved, lists eligible new jobs and explains excluded or uncertain roles, and every measurable criterion in `JOB_DISCOVERY.md` ("v0.4 acceptance criteria") passes. In short:
- at least 4 working automated connector types with approved terms reviews (at least 2 ATS, the generic career-page connector, at least 1 remote aggregator), plus manual intake;
- 0 wrongly eligible jobs on a labelled set of at least 150 English and Persian job texts;
- a coverage study of at least 20 Iranian employers, and at least 7 of 10 reference watchlist companies monitored automatically, or an owner decision if that proves infeasible;
- scheduler security checks pass: runs as the current user without elevation, no shell, verified enable/disable on all three OSes.

## Phase 5 — applications and learning → v0.5
- [ ] Application tracker.
- [ ] Approval queue (exact content, destination and attachments shown).
- [ ] Follow-up reminders.
- [ ] Skill gap analysis.
- [ ] Daily learning brief and progress.

**Exit:** user can manage an application pipeline and act on prioritized skill gaps.

## Phase 6 — scheduling and distribution → v1.0
- [ ] Missed-run catch-up and scheduler hardening.
- [ ] Optional desktop notifications.
- [ ] AI-host scheduling documented only where verified on real accounts; the local queue stays the default.
- [ ] Jalali dates and Persian PDF typography completed.
- [ ] Release workflow, versioned releases and a safe update path that never touches user data.

**Exit:** documented, controllable daily workflow with no unsupported subscription automation.

## Phase 7 — desktop UI
- [ ] Desktop app only after core workflows are stable.
- [ ] Accessible profile, jobs, resume, applications, learning and settings views.
- [ ] Shared domain core with CLI/MCP.
