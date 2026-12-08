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

## Phase 1 implementation decisions (2026-12-04)

Choices made while building v0.1 within the approved plan. Flag any you want changed.

| Area | Decision | Why |
|---|---|---|
| MCP tools in v0.1 | Read-only only: `get_careerpilot_status`, `get_candidate_profile`, `get_job_preferences`, `list_project_folders`, `list_profile_translations` | Host-written drafts need the review workflow, which arrives in Phase 2. Registering a project folder is the user's consent to scanning, so it stays in the CLI. |
| Translation staleness | Each write gets a revision; saving with `--translation-of <locale>` records that the text matches that locale's current text | Editing one language marks the other as out of date; saving a fresh translation brings them back in sync. |
| Jalali dates | Shown in the Jalali calendar only for full dates; month/year precision stays Gregorian with Persian digits | A Gregorian month spans two Jalali months, so converting would invent precision. |
| Skills | Canonical catalog with English and Persian names and aliases; unknown skills become `custom:<slug>` | Matching works on Persian job ads; nothing is rejected for being unknown. |
| User text status | Text typed by the user in the CLI is stored as approved; text from an AI host (not exposed yet) would be stored as draft | Keeps the approval model ready for Phase 2. |
| Data directory | `%APPDATA%\CareerPilot`, `~/Library/Application Support/CareerPilot`, `$XDG_DATA_HOME/careerpilot`; mode 700/600 on macOS/Linux | OS conventions; private by default. |
| Export format | Zip with `manifest.json` (checksums, versions) and `data.json`; built with `fflate` (pure JavaScript, no native code) | Readable without CareerPilot; restorable across schema versions. |
| Tooling | Vitest for tests; TypeScript 6.0.x | typescript-eslint does not yet support TypeScript 7. |

## Phase 2 implementation decisions (2026-12-04)

Choices made while building v0.2 within the approved plan. Flag any you want changed.

| Area | Decision | Why |
|---|---|---|
| Who scans | Scanning is CLI only (`careerpilot projects scan`). There is no MCP scan or file-read tool. | Consent must come from the user in their own terminal, and an AI host should not be able to read a repository through CareerPilot. |
| Consent | Typed phrase `scan <project>` per scan (or `--confirm` with the same phrase for scripts), bound to the hash of the preview shown | Every scan is an explicit act; files that appear after the preview are not read. |
| AI sharing | Per project: `none` (default), `summary`, `excerpts`. Every MCP result with user data carries a `disclosure` field. | Permission to scan locally is not permission to send content to an AI provider. |
| Git | Read `.git` with isomorphic-git through a read-only, jailed file layer; never run the `git` binary | Running git on an untrusted repository can execute hooks, fsmonitor, filters and credential helpers from its config. |
| Evidence basis | `observed` needs a manifest entry corroborated by code (imports or usage) or a direct file fact; a manifest entry alone is `inferred`; technologies only named in docs are listed but never proposed | "Do not infer a technology from an unrelated file." |
| Host proposals | `propose_evidence` can only add `proposed` items. A host-cited excerpt that CareerPilot finds in the file is stored as `inferred` (confidence at most `medium`); anything else as `unsupported`/`low`. At most 200 waiting. | An AI statement is never a fact by itself, and a host must not flood the review queue. |
| Approval | Bound to the content hash shown; needs both stdin and stdout to be a TTY, no AI host environment markers, and a typed 4-character code; `unsupported` items also need a user note | Defence in depth around the rule that only the user approves. |
| Audit trail | `evidence_events` is append-only (SQLite triggers) and only `user_cli` may approve, reject, edit, reopen or apply (CHECK constraint) | A complete local trail that the application itself cannot rewrite. |
| Rescans | Never change approved, rejected or user-edited items | User decisions are not overwritten by automation. |
| Resume import | Markdown, text, DOCX (streamed unzip with entry and size caps, DOCTYPE refused) and text PDF (pdf.js, 30 pages). Low text yield is reported as unreadable; Persian PDFs are marked partial. Jalali dates are kept as text. | Never invent content; Persian PDF text order is unreliable; converting partial Jalali dates would invent precision. |
| New dependencies | `ignore` (gitignore rules), `isomorphic-git`, `pdfjs-dist` (all pure JavaScript, no install scripts) | No native code or external programs. |
| Codex | `careerpilot mcp install codex` runs `codex mcp add` (no shell); `mcp config --toml` prints the equivalent `config.toml` table; optional Codex rules forbid approval and destructive commands. Tested against Codex CLI 0.174.0 in CI; a live signed-in session is not tested. | Official documented setup only. |

## Phase 3 implementation decisions (2026-12-08)

Choices made while building v0.3 within the approved plan. Flag any you want changed.

| Area | Decision | Why |
|---|---|---|
| Facts | A resume may cite only facts: approved profile text, profile records (positions, education, skills, languages, achievements) and approved, unchanged evidence. Each fact carries the numbers and technologies it contains. | "The master profile is the single source of truth"; the fact list makes every sentence traceable. |
| Checks | Deterministic: a sentence may contain only numbers and technologies found in the facts it cites; position bullets may cite only that position; copied facts (employer, title, dates, contact, education, languages) must match the profile; English and Persian versions must agree. Ambiguous words (Go, React, ...) only warn. | Rules that can be tested and explained, with no model involved. They cannot judge meaning, so review stays mandatory. |
| Who writes | CareerPilot never writes prose. Without AI, it reuses the user's own sentences verbatim and only reorders them; with an AI host, the host writes and CareerPilot checks. | No model API; no invented wording. |
| Host drafts | Strict schema; copied facts cannot be set by the host; drafts with errors are refused and not stored; at most 50 host drafts and 200 host jobs waiting; facts from unshared projects removed from the context and refused in drafts. | Same boundary as `propose_evidence`. |
| Job sources in cover letters | A sentence may cite `job:<id>`. Job technologies and numbers are allowed only in sentences that cite nothing else and do not speak about the candidate (English and Persian first-person words). | Lets a letter talk about the role without letting the job posting become a fact about the user. |
| Versions | Immutable versions (database trigger), append-only history, approval bound to the content hash, re-check before approval and before final export. A version whose cited facts changed exports as a draft. | Approving one text never approves a later one. |
| Tool names | Host write tools are `add_job_posting`, `propose_resume_draft` and `propose_cover_letter_draft` (not "save"), so no tool name suggests saving, approving, exporting or fetching. | The Phase 2 test that forbids those words stays strict. |
| Job intake | Pasted text, files and one URL fetched only from the CLI, with public-address checks on every redirect, size, time and redirect limits; JSON-LD `JobPosting` preferred. AI hosts can add text only. | Manual intake without turning CareerPilot into a fetcher an AI host or a job link can point at the local network. |
| Job analysis | Rule-based (English and Persian headings, bullets, years, seniority, employment type, arrangement, languages); fit from approved evidence strength. Eligibility is not judged in v0.3. | Deterministic and explainable; eligibility belongs to Phase 4 with its own acceptance criteria. |
| DOCX | Hand-written OOXML (fflate zip), right-to-left paragraphs (`w:bidi`) and per-script runs (`w:rtl`, Persian and Latin fonts), fixed timestamps so the same version gives the same bytes. | No native tools or large dependencies; exact control over RTL markup. |
| PDF | pdfkit with the standard Helvetica font for English (no font file; non-WinAnsi text refused). Persian PDF is an experimental spike (bidi-js + fontkit, user-supplied font) and never final; see `docs/spikes/PERSIAN_PDF.md`. | A correct English PDF now; Persian PDF text extraction is not yet correct. |
| Persian list lines | Items in Persian lists (contact details, title and employer, skills) are followed by a right-to-left mark. | Neighbouring English items would otherwise merge into one left-to-right run and read in the wrong order. |
| Export | Draft unless approved, unchanged and passing checks; DRAFT mark and `-draft` file name; never overwrite; private file permissions; warning inside a Git working tree; every export recorded. | A draft can never be mistaken for a final document. |
| New dependencies | `pdfkit` (with fontkit) and `bidi-js`, both pure JavaScript with no install scripts; `@types/pdfkit` for development. | No native code or external programs. |
