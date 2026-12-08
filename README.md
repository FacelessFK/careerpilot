# CareerPilot

**Your Career. Your AI. Your Computer.**

CareerPilot is an open-source, local-first career assistant for developers. It keeps your career profile on your own computer and lets the AI host you already use (Claude Code or OpenAI Codex) read it through MCP. There is no CareerPilot account, no cloud database, no telemetry and no paid model API.

> **Status: v0.3 (internal alpha, unreleased).** v0.1 is the local foundation: setup, a bilingual (English/Persian) candidate profile, job preferences, minimal work eligibility, a project folder registry, backup/export/restore/delete, and an MCP server. v0.2 adds project intelligence: a consented, read-only project scanner, an evidence bank with an interactive review and approval workflow, resume import, and OpenAI Codex setup. v0.3 adds the resume workspace: English and Persian master resumes, manual job intake, tailored resumes and cover letters that cite your approved facts sentence by sentence, consistency checks, version history, review and export to DOCX, Markdown and PDF. Automated job discovery and application tracking are **not implemented yet**; see [docs/ROADMAP.md](docs/ROADMAP.md).

## Requirements

- Node.js **24.15.0 or later** (current LTS 24.x or 26.x). CareerPilot uses the built-in `node:sqlite` module, so nothing needs to be compiled.
- Git.
- Windows, macOS or Linux.
- Optional: [Claude Code](https://code.claude.com/docs) or [OpenAI Codex](https://learn.chatgpt.com/docs/extend/mcp.md?surface=cli) to use CareerPilot from your AI host.

## Install

```sh
git clone https://github.com/FacelessFK/careerpilot.git
cd careerpilot
npm install
npm run setup
```

`npm run setup` checks your Node.js version, builds CareerPilot, creates your private data directory and database, optionally starts your profile, shows the privacy notes, and prints the commands that connect Claude Code and Codex. It finishes with a health check. Run it again at any time; it never overwrites your data.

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

## Turn your projects and resume into evidence (v0.2)

```sh
careerpilot projects preview order-service     # what would be read, what is excluded and why; reads nothing
careerpilot projects scan order-service        # shows the preview again, asks you to type "scan order-service"
careerpilot projects report order-service      # languages, frameworks, dependencies, architecture, tests, deployment
careerpilot resume import ~/Documents/resume.docx
careerpilot review                             # approve, edit or reject each proposed item, in your own terminal
careerpilot evidence skills                    # skills with their evidence strength
```

- **Scanning is read-only.** CareerPilot never runs project code, scripts, package managers, hooks or the `git` program. It honours `.gitignore` and `.careerpilotignore`, always skips secrets (`.env*`, keys, certificates, credential files and folders), never follows symlinks, and stops at file count, depth and size limits. `projects report --files` lists every included and excluded file.
- **Evidence, not claims.** Every finding records its source file and line, a short excerpt, a confidence level and whether it was directly **observed**, a reasonable **inference**, or **unsupported**. A technology that only appears in documentation is listed but never proposed. Nothing becomes part of your profile or a resume until you approve it.
- **Only you approve.** `careerpilot review` runs only in an interactive terminal, refuses to run inside a Claude Code or Codex shell, and asks you to type a short code for each approval. Every decision is kept in an append-only local audit trail (`careerpilot review --history`). No MCP tool can approve anything.
- **Resume import** accepts Markdown, text, DOCX and text-based PDF in English or Persian. Scanned PDFs are reported as unreadable instead of guessed; for Persian, DOCX or Markdown is more reliable than PDF.

## Tailor your resume to a job (v0.3)

```sh
careerpilot resume master --locale all          # English and Persian master resumes from your approved facts
careerpilot jobs add --url https://jobs.example.com/backend-engineer   # or --file, --text, or paste
careerpilot jobs show <job>                     # requirements with line numbers and how you fit
careerpilot resume tailor <job>                 # a tailored draft without AI (or ask Claude Code / Codex)
careerpilot cover-letter create <job>
careerpilot resume view <version>               # every sentence with the facts behind it, and what changed
careerpilot resume review                       # approve in your own terminal
careerpilot resume export <version> --format docx   # also md and pdf (English)
```

- **Nothing is invented.** Every sentence cites facts from your approved profile or evidence. A sentence may only contain numbers and technologies that are in those facts; skills must be approved; English and Persian versions must agree. Drafts that break a rule are refused.
- **Two ways to tailor.** Without AI, CareerPilot keeps your own sentences word for word and reorders them for the job. With Claude Code or Codex, the AI writes and CareerPilot checks every sentence before storing it as a draft.
- **Only you approve.** `resume review` has the same safeguards as `review`. Unapproved or changed versions export with a DRAFT mark. No AI tool can approve or export.
- **English and Persian.** DOCX in both (right-to-left for Persian), Markdown in both, PDF in English. Persian PDF is an experimental option; see [docs/spikes/PERSIAN_PDF.md](docs/spikes/PERSIAN_PDF.md).

The guide is [docs/RESUME_WORKSPACE.md](docs/RESUME_WORKSPACE.md); the full command reference is in [docs/CLI.md](docs/CLI.md).

## Connect Claude Code or Codex

```sh
careerpilot mcp install claude      # runs "claude mcp add" for you (user scope)
careerpilot mcp install codex       # runs "codex mcp add" for you (writes ~/.codex/config.toml)
careerpilot mcp config              # or print both commands, a .mcp.json entry and a config.toml entry
claude mcp get careerpilot          # check the connection (Codex: codex mcp get careerpilot)
```

CareerPilot registers itself as a local stdio MCP server using the absolute path of your Node.js binary and of the CareerPilot entry script, so no shell is involved. Both hosts use your own sign-in; CareerPilot never asks for API keys. It offers these tools:

| Tool | What it returns |
|---|---|
| `get_careerpilot_status` | Version, schema version and counts; no personal details |
| `get_candidate_profile` | Profile, experience, achievements, education, skills and languages in `en` or `fa` |
| `get_job_preferences` | Roles, seniority, employment types, markets, countries, arrangements, salary floor, resume languages |
| `list_project_folders` | Folders you registered and their AI sharing level |
| `list_profile_translations` | English/Persian texts and which translations are out of date |
| `get_project_summary` | The latest scan summary of projects you chose to share |
| `get_skill_evidence` | Evidence items (approved by default) and per-skill evidence strength |
| `propose_evidence` | Adds one **proposed** evidence item for you to review |
| `list_job_postings`, `get_job_posting` | Jobs you added, their requirements and your fit (job text is marked untrusted) |
| `add_job_posting` | Adds a job from text (CareerPilot never fetches URLs for an AI host) |
| `get_tailoring_context` | The facts the AI may cite, the master resume and the drafting rules |
| `propose_resume_draft`, `propose_cover_letter_draft` | Checks a draft the AI wrote and stores it as a **draft** for you to review, or returns what to fix |
| `list_resume_versions`, `get_resume_version`, `check_resume_consistency` | Versions, their claim-to-fact map and checks |

**What your AI provider sees.** Scanning a project locally does not share it with your AI host. Each project's AI sharing level is `none` until you change it with `careerpilot projects share <project> summary` (detected technologies, paths and counts) or `excerpts` (plus short excerpts of up to 300 characters). Full files and repositories are never returned, and every result carries a disclosure that the content may be sent to your AI provider.

Work-eligibility details are never returned to the AI host. No tool can scan a project, read arbitrary files, fetch a URL, approve, export, submit, send, apply, delete or restore anything, and tests fail the build if one is added. The write tools only add things for you to review.

Add the agent rules from `careerpilot mcp instructions` to your `CLAUDE.md` or `AGENTS.md`, and consider the suggested Claude Code deny rules it prints (`--codex-rules` prints the Codex equivalent). Codex details, and exactly what was and was not tested, are in [docs/AI_HOSTS_AND_MCP.md](docs/AI_HOSTS_AND_MCP.md).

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
- Registering a project folder reads nothing. Each scan shows a preview first and needs your typed consent. Scan results stay local unless you choose an AI sharing level for that project.

Backup, export, restore and delete are described in [docs/DATA.md](docs/DATA.md). `careerpilot doctor` checks your installation at any time.

## Documentation

- [docs/CLI.md](docs/CLI.md): every command.
- [docs/RESUME_WORKSPACE.md](docs/RESUME_WORKSPACE.md): resumes, cover letters, checks, review and export.
- [docs/DATA.md](docs/DATA.md): data directory, backup, export, restore, delete.
- [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): code layout, scripts, database drivers, tests and CI.
- Product specification: [PRD](docs/PRD.md), [architecture](docs/ARCHITECTURE.md), [decisions](docs/DECISIONS.md), [AI hosts and MCP](docs/AI_HOSTS_AND_MCP.md), [security and privacy](docs/SECURITY_AND_PRIVACY.md), [job discovery](docs/JOB_DISCOVERY.md), [resumes and learning](docs/RESUME_AND_LEARNING.md), [scheduler](docs/SCHEDULER.md), [roadmap](docs/ROADMAP.md), and the original [brief](docs/BRIEF.md).
- [CHANGELOG.md](CHANGELOG.md).

## Known limitations of v0.3

v0.3 is an internal alpha.

- No automated job discovery, job board connectors, scheduling, application tracking or learning plans yet (Phases 4 and 5). Jobs are added by hand.
- Work-location eligibility, sponsorship and relocation are not checked; job fit covers skills only.
- Resume checks compare numbers, technologies and fact references; they cannot judge meaning ("led the team" versus "was on the team"). Read every version before you approve it.
- A technology outside CareerPilot's catalog and your own skills is not recognised, so it is not caught as invented. Ambiguous words (Go, React, Swift, ...) only give warnings.
- Job analysis is rule-based: requirements written as prose or under unusual headings may be missed.
- Employer names, job titles and institutions are stored once, not per language.
- English PDF uses the PDF standard fonts and refuses characters outside Western European text (use DOCX). Persian PDF is experimental and never final; its copied text comes out in the wrong order.
- URL intake checks addresses before connecting but cannot fully exclude DNS rebinding; pages behind a login are not supported (save the page and use `--file`).
- The MCP server cannot edit your profile; use the CLI.
- Project analysis recognises common ecosystems (npm, Python, Go, Rust, Java/Kotlin, PHP, Ruby, .NET, Dart) by their manifests, imports and config files. It does not work out which parts of a project you personally wrote; git statistics only count your commits overall.
- A nested `.gitignore` cannot re-include a file that a parent folder's ignore rules exclude (the file stays excluded).
- Git metadata is skipped for linked worktrees, submodules and repositories that use object alternates, and for histories over 512 MB.
- Persian text extracted from PDFs can come out in the wrong order; import Persian resumes as DOCX or Markdown. Jalali dates in imported resumes are kept as text for you to enter.
- Codex setup is tested against the Codex CLI's own config and rules commands, but not in a live signed-in Codex session (see [docs/AI_HOSTS_AND_MCP.md](docs/AI_HOSTS_AND_MCP.md)).
- Reading project files can update their last-access time; nothing else about them changes.
- Persian dates: full dates can be shown in the Jalali calendar; month- or year-precision dates are shown in the Gregorian calendar with Persian digits, because a Gregorian month spans two Jalali months.
- CareerPilot runs as your own OS user. Any program running as you, including an AI agent with unrestricted shell access, can read or change the data directory, and could imitate a terminal. The review safeguards reduce that risk but cannot rule it out. Do not run AI agents in unrestricted permission modes over your CareerPilot data.

## License

[MIT](LICENSE)
