# Product decisions

Revised 2026-12-04 after the owner's plan review. These are decided unless marked otherwise. Implementation must still flag anything that conflicts with current official provider documentation.

## Core decisions

| Area | Decision |
|---|---|
| Product | Open-source CareerPilot, MIT licence |
| Main language | TypeScript (strict) |
| Runtime | Node.js LTS; minimum 24.15.0; tested on 24.15.0, latest 24.x and latest 26.x |
| Backend | No required hosted backend |
| Data | SQLite behind an independent driver adapter; `node:sqlite` first, `better-sqlite3` as a swappable fallback |
| AI | User's own official AI host/account; no paid model APIs, no Anthropic API, no OpenAI API or Agents API |
| Integrations | MCP over stdio; core workflows use plain MCP tool calls only |
| First hosts | Claude Code and OpenAI Codex |
| UI | CLI first; desktop UI later |
| Install | `git clone`, `npm install`, `npm run setup` |
| User markets | Iran + worldwide |
| Iran companies | Ten dynamically recommended companies with cited sources, confirmed by the user, editable |
| International remote | Only if the candidate's country is explicitly eligible; unverified regions are `needs_verification` |
| International onsite/hybrid | Sponsorship and/or relocation must be verified |
| Employment | Full-time and contract |
| Seniority | User-configurable; initial example mid-level/senior |
| Resume languages | English (LTR) and Persian (RTL) from one set of facts, designed in from the start |
| Applications | Human approval required; no automatic applications or outbound messages |
| Approvals | Granted only by the user in the interactive CLI, never by an AI agent |
| Work eligibility data | Minimal; never passport numbers, national IDs or immigration documents |
| Project access | Explicit opt-in, read-only |
| Scheduler | Local OS scheduler for deterministic collection; local pending-task queue for AI work by default |
| Encryption at rest | Rely on OS disk encryption initially; documented |
| Profiles | One profile per data directory |

## Release plan

| Release | Scope |
|---|---|
| v0.1 | Local foundation, database and candidate profile |
| v0.2 | Project intelligence, repository scanning, evidence bank, resume import |
| v0.3 | Resume workspace and tailoring, manual job intake (internal alpha) |
| v0.4 | First public release, including automated job discovery and daily local collection |
| v0.5 | Application tracking and learning agent |
| v1.0 | Complete scheduling, notifications and stable distribution |

## Decisions on the 16 Phase 0 questions

| # | Question | Decision |
|---|---|---|
| 1 | First public release | v0.4 |
| 2 | When CI starts | Phase 1 |
| 3 | Manual job intake | Phase 3 |
| 4 | Resume import | Phase 2 |
| 5 | Unattended AI | Local queue by default; official host integrations only |
| 6 | Who approves | Explicit user approval outside autonomous AI execution (interactive CLI) |
| 7 | Iranian sources | Official company career pages first; other sources only after a terms review |
| 8 | Regional eligibility | Unverified regions remain `needs_verification` |
| 9 | Resume language | Persian and English architecture from the beginning |
| 10 | Profiles | One profile per data directory |
| 11 | Iranian companies | Dynamic recommendations with sources and user confirmation |
| 12 | Desktop UI | CLI first; desktop UI later |
| 13 | Licence | MIT |
| 14 | Installation | Git clone + npm install + npm run setup |
| 15 | Encryption | OS disk encryption initially; documented clearly |
| 16 | Node.js minimum | 24.15.0, the first 24.x release where `node:sqlite` is a release candidate |
