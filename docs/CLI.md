# CLI reference (v0.3)

Run commands as `careerpilot <command>` after `npm link --workspace @careerpilot/cli`, or as `npm run careerpilot -- <command>` from the checkout. Every command accepts `--help`. Commands that print data accept `--json` for machine-readable output.

IDs are shown shortened to 8 characters; you can pass any unique prefix of at least 4 characters.

Dates are `YYYY`, `YYYY-MM` or `YYYY-MM-DD`; give only the precision you actually know. Countries are ISO 3166-1 alpha-2 codes (`IR`, `DE`, `CA`). Languages for text are `en` (English, left-to-right) and `fa` (Persian, right-to-left).

## Setup and health

| Command | What it does |
|---|---|
| `setup [--non-interactive] [--name] [--email] [--country] [--locale] [--install-claude]` | Creates the data directory and database (or migrates an existing one), optionally starts your profile, shows privacy notes and the Claude Code command, then runs the health check. Non-interactive automatically when not in a terminal or when `CI` is set. |
| `doctor [--json]` | Read-only checks: Node.js version, SQLite driver, data directory location and permissions, database integrity and foreign keys, schema version, profile, missing project folders, MCP entry script, Claude Code and Codex on PATH, disk encryption reminder. Exits non-zero when a check fails. |
| `status [--json]` | Data directory, driver, schema version and record counts. |

## Profile

| Command | What it does |
|---|---|
| `profile show [--locale en\|fa] [--json]` | Shows your profile in one language. Missing text falls back to the other language and is marked; outdated translations are flagged. |
| `profile set [--name] [--email] [--phone] [--city] [--country] [--locale] [--link label=url ...] [--clear-links]` | Creates or updates language-neutral contact facts. Pass `""` to clear email, phone, city or country. `--locale` sets the default profile language. |
| `profile text <headline\|summary> --locale <l> (--text "..." [--translation-of <l>] \| --clear)` | Sets or removes the headline or summary in one language. |
| `experience add --employer --title --start [--end] [--current] [--type] [--city] [--country] [--arrangement] [--description] [--locale]` | Adds a position. `--type` is `full_time`, `contract`, `part_time`, `internship` or `freelance`; `--arrangement` is `onsite`, `hybrid` or `remote`. |
| `experience update <id> [same options] [--not-current]` | Changes a position. Date order is re-validated. |
| `experience list` / `experience remove <id>` | Lists positions / deletes one with its achievements and texts. |
| `achievement add --text [--locale] [--experience <id>] [--metric <n>] [--unit] [--date]` | Adds an achievement, optionally tied to a position, with an optional numeric metric. |
| `achievement list` / `achievement remove <id>` | |
| `education add --institution [--degree] [--field] [--start] [--end] [--description] [--locale]` | |
| `education list` / `education remove <id>` | |
| `language set <code> <proficiency>` | Adds or updates a spoken language. Proficiency: `native`, `c2`, `c1`, `b2`, `b1`, `a2`, `a1`. |
| `language list` / `language remove <code>` | |
| `skill add <name> [--level] [--years]` | Adds or updates a self-declared skill. Known names and aliases in English or Persian (`postgres`, `پایتون`, `k8s`) map to a canonical skill with both display names; others become custom skills. Level: `beginner`, `intermediate`, `advanced`, `expert`. |
| `skill list` / `skill remove <name>` | |

## English and Persian text

Descriptive text is stored per language; facts (dates, numbers, employers, titles, technologies) are stored once.

| Command | What it does |
|---|---|
| `text set <entity> <id> <field> --locale <l> --text "..." [--translation-of <l>]` | Sets text for `profile` (`headline`, `summary`), `experience` (`description`), `education` (`description`), `achievement` (`text`) or `project_folder` (`description`). Use `profile` as the id for the profile. |
| `text list [--stale]` | Lists all texts, or only those whose translation is out of date. |
| `text remove <entity> <id> <field> --locale <l>` | |

How staleness works: when you change the text in one language, the other language's text is marked out of date. When you save a text with `--translation-of en` (or `fa`), CareerPilot records that it matches the current text in that language, and both are in sync again.

## Preferences and work eligibility

| Command | What it does |
|---|---|
| `preferences show` | |
| `preferences set [--roles] [--seniority] [--employment] [--markets] [--countries] [--arrangements] [--salary AMOUNT:CURRENCY:PERIOD \| --no-salary] [--timezone] [--resume-locales]` | Lists are comma-separated. Seniority: `intern, junior, mid, senior, staff, principal, lead, manager`. Employment: `full_time, contract`. Markets: `iran, international`. Arrangements: `remote, hybrid, onsite`. Salary period: `year, month, hour`. Timezone: IANA name such as `Asia/Tehran`. |
| `eligibility show` | |
| `eligibility set [--work-from] [--right-to-work] [--needs-sponsorship yes\|no\|unknown] [--relocate yes\|no\|unknown] [--relocation-countries]` | Only these minimal facts are stored. There is no field for passport, national ID, visa or permit numbers, and input that looks like them is rejected. These details are never sent to the AI host. |

## Project folders

| Command | What it does |
|---|---|
| `projects add <path> [--name] [--description] [--locale]` | Registers a folder. This records the folder only; nothing is read until you scan it. Refused: missing paths, files, filesystem roots, your home folder, the CareerPilot data directory, and credential or profile folders such as `.ssh`, `.aws`, `.config`, `Library`, `AppData`. Symlinks are resolved and the policy applies to the real target. |
| `projects list [--json]` | Registered folders with their AI sharing level and last scan. |
| `projects preview <project> [--all] [limit options] [--json]` | Shows what a scan would read and what is excluded, with reasons. Reads directory listings and ignore files only. |
| `projects scan <project> [--author-email <e>...] [--no-git] [--confirm "scan <project>"] [limit options] [--json]` | Shows the preview, asks you to type `scan <project>`, then reads the previewed files read-only, analyses them and adds proposed evidence. Nothing is approved. `--confirm` gives the same consent in scripts. `--author-email` (default: your profile email) is used to count your own commits. |
| `projects report <project> [--files] [--json]` | The latest scan: findings with basis and confidence, languages, dependencies, git statistics, technologies only mentioned in docs, and (with `--files`) every included, excluded and skipped path with its reason. |
| `projects share <project> none\|summary\|excerpts` | Chooses what AI hosts may read about this project through MCP. Default `none`. See [AI_HOSTS_AND_MCP.md](AI_HOSTS_AND_MCP.md). |
| `projects remove <name or id>` | Unregisters a folder. The folder itself is never touched; its evidence and scan history are kept. |

Limit options for `preview` and `scan`: `--max-files` (default 5000, max 20000), `--max-depth` (12, max 25), `--max-file-kb` (512, max 2048), `--max-total-mb` (32, max 128). Add a `.careerpilotignore` file (same syntax as `.gitignore`) to a project to exclude more paths.

## Evidence and review

Evidence items are things CareerPilot (or your AI host) found that might go on a resume. Each has a basis (`observed`: seen directly in a file; `inferred`: a reasonable conclusion from what was seen; `unsupported`: a statement without verifiable evidence), a confidence (`high`, `medium`, `low`), a status (`proposed`, `approved`, `rejected`) and a source (project file and line, git metadata, resume line, or AI host statement) with a short excerpt.

| Command | What it does |
|---|---|
| `review [--project <p>] [--kind <k>]` | Goes through proposed items one by one: `[a]pprove`, `[e]dit`, `[r]eject`, `[s]kip`, `[q]uit`. Approving needs the 4-character code shown on screen; unsupported items also need your own note. Approving a profile update (from a resume) applies it to your profile; approving a skill offers to add it to your skills. Only runs in an interactive terminal and refuses to run inside an AI host's shell. |
| `review --history [--limit n]` | The audit trail: every proposal, edit, approval, rejection and reopen with time, actor and content hash. |
| `evidence list [--status] [--kind] [--project] [--json]` | Read-only listing. |
| `evidence show <id> [--json]` | One item with its source and full history. |
| `evidence skills [--json]` | Skills with their evidence strength: `verified` (at least one approved, directly observed, high-confidence item), `supported` (approved evidence, but only inferences or weaker observations), `claimed` (nothing approved yet). |
| `evidence reopen <id>` | Returns an approved or rejected item to the review queue. |

A rescan never changes items you approved, rejected or edited.

## Resume import

| Command | What it does |
|---|---|
| `resume import <file> [--json]` | Imports `.md`, `.markdown`, `.txt`, `.docx` or a text-based `.pdf` (max 10 MB), in English or Persian. Contact details, experience, education, skills and languages become proposed evidence and proposed profile updates with the line they came from. Scanned PDFs are reported as unreadable; Persian PDFs are marked partial (use DOCX or Markdown for Persian). Jalali dates are kept as text for you to enter in review. |
| `resume list [--json]` / `resume show <id>` | Imported files / the extracted text with line numbers. |

## Jobs (manual intake, v0.3)

CareerPilot does not search for jobs in v0.3. You add each posting yourself. See [RESUME_WORKSPACE.md](RESUME_WORKSPACE.md).

| Command | What it does |
|---|---|
| `jobs add --text <text>` | Adds a pasted job description (40 to 60,000 characters). |
| `jobs add --file <path>` | Reads a saved `.txt`, `.md`, `.html`, `.docx` or text-based `.pdf`. |
| `jobs add --url <url>` | Fetches one page now: `http`/`https` only, no credentials in the URL, local and private network addresses refused on every redirect, at most 5 redirects, 2 MB and 20 seconds. Pages behind a login are not worked around. |
| `jobs add` | In a terminal: paste the text, then type `END` on its own line. |
| `... --title <title> --company <company> [--json]` | Options for every `jobs add`. The title is guessed from the text when omitted. |
| `jobs list [--all] [--json]` | Jobs with their fit (strong/partial/gap). `--all` includes archived jobs. |
| `jobs show <job> [--text] [--json]` | Requirements with line numbers, years, seniority, employment type, work arrangement and fit per requirement. `--text` prints the stored text. |
| `jobs set <job> --title/--company` | Corrects the title or company. |
| `jobs archive <job>` / `jobs unarchive <job>` | Hides or restores a job. Versions made for it are kept. |

The same text is stored once; adding it again shows the existing job. Work-location eligibility, sponsorship and relocation are not checked in v0.3.

## Resumes and cover letters (v0.3)

| Command | What it does |
|---|---|
| `resume master [--locale en\|fa\|all]` | Builds the master resume from your approved profile and evidence. Default: your resume languages (`preferences set --resume-locales`). |
| `resume tailor <job> [--locale ...]` | A tailored draft without AI: your own sentences, word for word, reordered for the job, with a change summary. |
| `cover-letter create <job> [--locale ...]` | A short cover letter draft without AI from the job title, company and your matching facts. |
| `resume versions [--job <job>] [--kind resume\|cover_letter] [--json]` | All versions with status (draft, approved, rejected) and who made them. |
| `resume view <version> [--calendar persian] [--json]` | The version as text, every sentence with the facts it cites, the change summary and the checks. |
| `resume check [version] [--json]` | Re-runs the checks against your current profile. Without a version: checks that your English and Persian profile texts agree. |
| `resume diff <a> <b>` | Line-by-line comparison of two versions. |
| `resume history [version]` | Audit trail: created, approved, rejected, reopened, exported, with who did it. |
| `resume review [version]` | Interactive terminal only, never inside AI agent sessions. Shows each draft; approve (typed code), reject (optional reason), skip or quit. Errors block approval. |
| `resume reopen <version>` | Returns an approved or rejected version to draft. |
| `resume export <version> --format md\|docx\|pdf` | Writes the file to `<data dir>/documents/` or `--output <file or folder>`. Final only if approved and unchanged; otherwise marked DRAFT with `-draft` in the name. Never overwrites. `--calendar persian` for Jalali dates in Persian documents. Persian PDF needs `--experimental-persian-pdf --font <file.ttf>` and is never final (see [spikes/PERSIAN_PDF.md](spikes/PERSIAN_PDF.md)). |

`resume import`, `resume list` and `resume show` (Phase 2) work as before.

## Data lifecycle

See [DATA.md](DATA.md).

| Command | What it does |
|---|---|
| `backup` / `backup --list` | Writes a consistent copy of the database to `backups/` / lists backups. |
| `export [--output file.zip]` | Writes a versioned zip of all data and documents (default: `<data dir>/exports/`). |
| `restore <file> [--confirm "replace my careerpilot data"]` | Restores a `.db` backup or `.zip` export after a typed confirmation, saving the current data to `backups/` first. |
| `delete [--keep-backups] [--confirm "delete my careerpilot data"]` | Lists exactly what will be deleted, then deletes the data directory after a typed confirmation. |

## AI host (MCP)

| Command | What it does |
|---|---|
| `mcp` | Starts the MCP stdio server. AI hosts run this; you normally don't. stdout carries only MCP messages; logs go to stderr. |
| `mcp config [--json\|--toml]` | Prints the `claude mcp add` and `codex mcp add` commands, a `.mcp.json` entry (`--json` prints only that) and a Codex `config.toml` entry (`--toml` prints only that). |
| `mcp install claude [--scope user\|local\|project] [--dry-run]` | Runs `claude mcp add` for you (without a shell). On Windows, if `claude` is a `.cmd` shim, it prints the command for you to run instead. |
| `mcp install codex [--dry-run]` | Runs `codex mcp add careerpilot ...` for you (without a shell), which writes `~/.codex/config.toml`. Same Windows rule as above. |
| `mcp instructions [--json\|--codex-rules]` | Prints agent rules for `CLAUDE.md`/`AGENTS.md` and suggested Claude Code deny rules; `--codex-rules` prints Codex rules for `~/.codex/rules/careerpilot.rules`. |

## Environment variables

| Variable | Meaning |
|---|---|
| `CAREERPILOT_HOME` | Absolute path of the data directory (one profile per directory). |
| `CAREERPILOT_SQLITE_DRIVER` | `node:sqlite` (default) or `better-sqlite3` (install it first with `npm install better-sqlite3 --no-save`). |
| `CAREERPILOT_LOG_LEVEL` | `debug`, `info`, `warn` (default) or `error`. Logs go to stderr. |
| `CAREERPILOT_DEBUG` | Set to print stack traces for unexpected errors. |

## Exit codes

`0` success, `1` unexpected error, `2` invalid input (including rejected identity-document data), `3` not found, `4` conflict, `5` data from a newer CareerPilot, `6` not set up / invalid state, `7` unsafe path, `8` confirmation needed but not in a terminal, `9` environment problem (for example `doctor` found a failure).
