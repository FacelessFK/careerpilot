# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org).

## [0.3.0] - unreleased

Phase 3: resume workspace (internal alpha).

### Added
- Resume facts: approved profile text and records and approved, unchanged evidence, each with the numbers and technologies it allows.
- Master resumes in English (left to right) and Persian (right to left) from one set of facts: `resume master`.
- Manual job intake: `jobs add` from pasted text, a terminal paste, a saved file (`.txt`, `.md`, `.html`, `.docx`, `.pdf`) or one URL fetched on request (public addresses only, checked on every redirect; size, time and redirect limits; JSON-LD job data preferred). `jobs list/show/set/archive/unarchive`.
- Rule-based job analysis in English and Persian (requirements with line numbers, technologies, years, seniority, employment type, work arrangement, languages) and skill fit (strong, partial, gap, unknown).
- Tailored resumes without AI (`resume tailor`: your own sentences, verbatim, reordered) and with an AI host (`propose_resume_draft`), each with a claim-to-fact map and a change summary (emphasized, modified, added, omitted, requirements covered and not covered).
- Cover letters: a template without AI (`cover-letter create`) and AI host drafts (`propose_cover_letter_draft`).
- Checks (`resume check`): sources for every sentence; numbers and technologies only from the cited facts; facts from the right position; approved skills only; copied facts match the profile; stale or disagreeing translations; English/Persian counterparts agree; changed facts since the version was made; job-only sentences cannot make claims about the candidate.
- Immutable versions with an append-only history (`resume versions/view/diff/history`), interactive approval with the same safeguards as `review` (`resume review`), `resume reopen`.
- Export (`resume export`) to Markdown, DOCX (English and Persian, right-to-left markup and per-script fonts) and English PDF; final only for approved, unchanged versions, otherwise marked DRAFT. `--calendar persian` for Jalali dates. Experimental Persian PDF behind `--experimental-persian-pdf --font` (see `docs/spikes/PERSIAN_PDF.md`).
- MCP tools `list_job_postings`, `get_job_posting`, `add_job_posting` (text only), `get_tailoring_context`, `propose_resume_draft`, `propose_cover_letter_draft`, `list_resume_versions`, `get_resume_version`, `check_resume_consistency`. No tool can approve, export or fetch.
- Codex rules and Claude Code deny rules now also cover `resume review` and `resume reopen`.
- Database migration 0003 (job postings, documents, versions, version history).
- `docs/RESUME_WORKSPACE.md` and `docs/spikes/PERSIAN_PDF.md`.

### Changed
- `get_skill_evidence` no longer counts evidence from projects not shared with AI hosts in its per-skill summary, so skill names found only in unshared projects stay private.
- Refusal messages from `review` and `resume review` name the command that refused.

## [0.2.0] - unreleased

Phase 2: project intelligence.

### Added
- Project scanning: `projects preview` (reads nothing but directory listings and ignore files), `projects scan` with typed consent per scan, `projects report` with every included and excluded file and its reason. Read-only; never runs project code, package managers, hooks or git. Honours `.gitignore` and `.careerpilotignore`; built-in secret and credential exclusions that ignore files cannot override; content-based secret detection; file count, depth, per-file and total byte limits; symlinks never followed; root and file identity checked at read time.
- Hardened git metadata with isomorphic-git through a read-only, jailed file layer: commit counts and dates, the user's own commits, branch, sanitized remotes.
- Project analysis: languages, frameworks, libraries and dependencies (npm, PyPI, Go, Cargo, Maven, Gradle, Composer, Bundler, NuGet, pub), architecture, databases and infrastructure, testing, CI and deployment, APIs and functionality, each with an observed or inferred basis and file references. Technologies only named in documentation are listed but not proposed.
- Evidence bank: proposed, approved and rejected items with skill, description, source, excerpt, basis and confidence; append-only audit trail enforced by the database; skill strength (verified, supported, claimed).
- `careerpilot review`: interactive approve, edit, reject and skip, with a typed code per approval bound to the content hash; refuses without a terminal and inside AI host shells. `review --history`, `evidence list/show/skills/reopen`.
- Resume import (`resume import/list/show`): Markdown, text, DOCX and text-based PDF in English and Persian, into proposed evidence and profile updates with line references. Size, type, archive and XML protections.
- Per-project AI sharing (`projects share`: none, summary, excerpts; default none) and a disclosure on MCP results with user data.
- MCP tools `get_project_summary`, `get_skill_evidence` and `propose_evidence` (creates proposals only).
- OpenAI Codex: `mcp install codex`, `mcp config --toml`, `mcp instructions --codex-rules`, a Codex check in `doctor`, and CI jobs that test the configuration against the real Codex CLI on all three operating systems.
- Database migration 0002 (scans, resume imports, evidence items and events, project AI sharing).

### Changed
- `list_project_folders` no longer returns a folder's path unless the project is shared with AI hosts.
- `setup` also prints the Codex setup command and offers to run it when Codex is installed.

## [0.1.0] - unreleased

Phase 1: local foundation, database and candidate profile.

### Added
- npm workspaces `core` (pure domain), `infra` (Node adapters) and `cli` (the `careerpilot` command and MCP server), strict TypeScript, ESLint, Prettier and Vitest.
- `npm run setup` (guided or non-interactive) and `careerpilot doctor`.
- OS-appropriate private data directory, selectable with `CAREERPILOT_HOME`; one profile per directory.
- SQLite behind a driver adapter: built-in `node:sqlite` by default, `better-sqlite3` as an optional fallback, both covered by one contract test suite.
- Versioned plain-SQL migrations with checksums and refusal of newer databases.
- Candidate profile: contact details, links, experience, achievements with metrics, education, languages (CEFR), skills mapped to a canonical English/Persian catalog.
- English and Persian text for every descriptive field, with translation staleness tracking.
- Job preferences and minimal work eligibility, with rejection of identity and immigration document data.
- Project folder registry (consent only; no scanning) with a path safety policy.
- Backup, versioned zip export, restore (with safety backup and forward migration) and delete (with an exact plan and typed confirmation).
- Read-only MCP stdio server with five tools, and Claude Code registration.
- GitHub Actions CI on Windows, macOS and Linux with Node 24.15.0, latest 24.x and latest 26.x, plus a better-sqlite3 job.
