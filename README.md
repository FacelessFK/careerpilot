# CareerPilot

**Your Career. Your AI. Your Computer.**

CareerPilot is an open-source, local-first career assistant for developers. It keeps your career profile on your own computer and lets the AI host you already use (Claude Code first, OpenAI Codex next) read it through MCP. There is no CareerPilot account, no cloud database, no telemetry and no paid model API.

> **Status: v0.1 (internal, unreleased).** This release is the local foundation: setup, a bilingual (English/Persian) candidate profile, job preferences, minimal work eligibility, a project folder registry, backup/export/restore/delete, and a read-only MCP server for Claude Code. Project scanning, resumes, job discovery and application tracking are **not implemented yet**; see [docs/ROADMAP.md](docs/ROADMAP.md).

## Requirements

- Node.js **24.15.0 or later** (current LTS 24.x or 26.x). CareerPilot uses the built-in `node:sqlite` module, so nothing needs to be compiled.
- Git.
- Windows, macOS or Linux.
- Optional: [Claude Code](https://code.claude.com/docs) to use CareerPilot from your AI host.

## Install

```sh
git clone https://github.com/FacelessFK/careerpilot.git
cd careerpilot
npm install
npm run setup
```

`npm run setup` checks your Node.js version, builds CareerPilot, creates your private data directory and database, optionally starts your profile, shows the privacy notes, and prints the command that connects Claude Code. It finishes with a health check. Run it again at any time; it never overwrites your data.

To run the CLI, use `npm run careerpilot -- <command>` from the checkout, or link the command once with `npm link --workspace @careerpilot/cli` so `careerpilot` works everywhere. The examples below use `careerpilot`.

### Update

```sh
git pull
npm install
npm run setup
```

Database migrations run automatically and only ever add to or transform your data. A database written by a newer CareerPilot is refused rather than damaged.

## Quick start

```sh
careerpilot profile set --name "Sara Ahmadi" --email sara@example.com --country IR --locale en
careerpilot profile text headline --locale en --text "Backend developer"
careerpilot profile text headline --locale fa --text "توسعه‌دهنده بک‌اند" --translation-of en
careerpilot experience add --employer "Digikala" --title "Backend Developer" --start 2021-03 --current \
  --description "Built the order service APIs"
careerpilot skill add postgres --level advanced --years 4
careerpilot language set fa native
careerpilot preferences set --roles "Backend Developer,Software Engineer" --seniority mid,senior \
  --employment full_time,contract --markets iran,international --resume-locales en,fa
careerpilot eligibility set --work-from IR --needs-sponsorship yes --relocate yes --relocation-countries DE,NL
careerpilot projects add ~/code/order-service
careerpilot profile show --locale fa
```

The full command reference is in [docs/CLI.md](docs/CLI.md).

## Connect Claude Code

```sh
careerpilot mcp install claude      # runs "claude mcp add" for you (user scope)
careerpilot mcp config              # or print the command and a .mcp.json entry to add yourself
claude mcp get careerpilot          # check the connection
```

CareerPilot registers itself as a local stdio MCP server using the absolute path of your Node.js binary and of the CareerPilot entry script, so no shell is involved. In v0.1 the server is **read-only**; it offers five tools:

| Tool | What it returns |
|---|---|
| `get_careerpilot_status` | Version, schema version and counts; no personal details |
| `get_candidate_profile` | Profile, experience, achievements, education, skills and languages in `en` or `fa` |
| `get_job_preferences` | Roles, seniority, employment types, markets, countries, arrangements, salary floor, resume languages |
| `list_project_folders` | Folders you registered (nothing is scanned) |
| `list_profile_translations` | English/Persian texts and which translations are out of date |

Work-eligibility details are never returned to the AI host. No tool can approve, submit, send, apply, delete or restore anything, and a test fails the build if one is added.

Add the agent rules from `careerpilot mcp instructions` to your `CLAUDE.md` or `AGENTS.md`, and consider the suggested Claude Code deny rules it prints. OpenAI Codex setup is verified and documented in v0.2.

## Your data and privacy

- Everything lives in one data directory on your computer. One directory holds exactly one profile.
  - Windows: `%APPDATA%\CareerPilot`
  - macOS: `~/Library/Application Support/CareerPilot`
  - Linux: `$XDG_DATA_HOME/careerpilot` or `~/.local/share/careerpilot`
  - Override with `CAREERPILOT_HOME=/absolute/path` (for example, to keep a separate test profile). CareerPilot refuses a data directory inside its own source folder.
- On macOS and Linux the directory is readable only by you (mode 700, files 600).
- **CareerPilot does not encrypt its database.** Turn on OS disk encryption: BitLocker (Windows), FileVault (macOS) or LUKS (Linux).
- When you ask your AI host to read your profile, the host may send that content to its provider under the provider's terms. Local storage does not mean model inference is offline.
- CareerPilot never stores passport, national ID, visa or permit numbers, or immigration documents, and rejects input that looks like them.
- Registering a project folder records your consent only. Nothing is read until scanning arrives in v0.2, and scanning will always show a preview and ask first.

Backup, export, restore and delete are described in [docs/DATA.md](docs/DATA.md). `careerpilot doctor` checks your installation at any time.

## Documentation

- [docs/CLI.md](docs/CLI.md): every command.
- [docs/DATA.md](docs/DATA.md): data directory, backup, export, restore, delete.
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): code layout, scripts, database drivers, tests and CI.
- Product specification: [PRD](docs/PRD.md), [architecture](docs/ARCHITECTURE.md), [decisions](docs/DECISIONS.md), [AI hosts and MCP](docs/AI_HOSTS_AND_MCP.md), [security and privacy](docs/SECURITY_AND_PRIVACY.md), [job discovery](docs/JOB_DISCOVERY.md), [resumes and learning](docs/RESUME_AND_LEARNING.md), [scheduler](docs/SCHEDULER.md), [roadmap](docs/ROADMAP.md), and the original [brief](docs/BRIEF.md).
- [CHANGELOG.md](CHANGELOG.md).

## Known limitations of v0.1

- No project scanning, evidence bank, resume import, resume generation, job discovery, application tracking or learning plans yet.
- The MCP server is read-only; edit your profile with the CLI.
- Only Claude Code setup is automated. Codex follows in v0.2.
- Persian dates: full dates can be shown in the Jalali calendar; month- or year-precision dates are shown in the Gregorian calendar with Persian digits, because a Gregorian month spans two Jalali months.
- CareerPilot runs as your own OS user. Any program running as you, including an AI agent with unrestricted shell access, can read or change the data directory. Do not run AI agents in unrestricted permission modes over your CareerPilot data.

## License

[MIT](LICENSE)
