# CLI reference (v0.1)

Run commands as `careerpilot <command>` after `npm link --workspace @careerpilot/cli`, or as `npm run careerpilot -- <command>` from the checkout. Every command accepts `--help`. Commands that print data accept `--json` for machine-readable output.

IDs are shown shortened to 8 characters; you can pass any unique prefix of at least 4 characters.

Dates are `YYYY`, `YYYY-MM` or `YYYY-MM-DD`; give only the precision you actually know. Countries are ISO 3166-1 alpha-2 codes (`IR`, `DE`, `CA`). Languages for text are `en` (English, left-to-right) and `fa` (Persian, right-to-left).

## Setup and health

| Command | What it does |
|---|---|
| `setup [--non-interactive] [--name] [--email] [--country] [--locale] [--install-claude]` | Creates the data directory and database (or migrates an existing one), optionally starts your profile, shows privacy notes and the Claude Code command, then runs the health check. Non-interactive automatically when not in a terminal or when `CI` is set. |
| `doctor [--json]` | Read-only checks: Node.js version, SQLite driver, data directory location and permissions, database integrity and foreign keys, schema version, profile, missing project folders, MCP entry script, Claude Code on PATH, disk encryption reminder. Exits non-zero when a check fails. |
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
| `projects add <path> [--name] [--description] [--locale]` | Registers a folder for future analysis. This records consent only; v0.1 reads nothing. Refused: missing paths, files, filesystem roots, your home folder, the CareerPilot data directory, and credential or profile folders such as `.ssh`, `.aws`, `.config`, `Library`, `AppData`. Symlinks are resolved and the policy applies to the real target. |
| `projects list` | |
| `projects remove <name or id>` | Unregisters a folder. The folder itself is never touched. |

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
| `mcp config [--json]` | Prints the `claude mcp add` command and a `.mcp.json` entry. |
| `mcp install claude [--scope user\|local\|project] [--dry-run]` | Runs `claude mcp add` for you (without a shell). On Windows, if `claude` is a `.cmd` shim, it prints the command for you to run instead. |
| `mcp instructions [--json]` | Prints agent rules for `CLAUDE.md`/`AGENTS.md` and suggested Claude Code deny rules. |

## Environment variables

| Variable | Meaning |
|---|---|
| `CAREERPILOT_HOME` | Absolute path of the data directory (one profile per directory). |
| `CAREERPILOT_SQLITE_DRIVER` | `node:sqlite` (default) or `better-sqlite3` (install it first with `npm install better-sqlite3 --no-save`). |
| `CAREERPILOT_LOG_LEVEL` | `debug`, `info`, `warn` (default) or `error`. Logs go to stderr. |
| `CAREERPILOT_DEBUG` | Set to print stack traces for unexpected errors. |

## Exit codes

`0` success, `1` unexpected error, `2` invalid input (including rejected identity-document data), `3` not found, `4` conflict, `5` data from a newer CareerPilot, `6` not set up / invalid state, `7` unsafe path, `8` confirmation needed but not in a terminal, `9` environment problem (for example `doctor` found a failure).
