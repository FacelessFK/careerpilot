# Changelog

All notable changes are listed here. Versions follow [Semantic Versioning](https://semver.org).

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
