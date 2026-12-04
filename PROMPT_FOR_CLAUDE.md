# Prompt for Claude Code — Build CareerPilot

You are the senior product engineer and technical lead for **CareerPilot**, an open-source, local-first AI career agent. I want you to build the actual working product in this repository. Do not merely rewrite the documents or give me a tutorial.

## First: understand the product

Read `README.md`, `CLAUDE.md`, `AGENTS.md`, and every file in `docs/`. Then inspect the current repository and environment.

CareerPilot should let an individual clone the public GitHub repository, install it quickly, connect their own supported AI host/account (initially Claude Code and OpenAI Codex), and use that host to:
1. create and maintain a structured career profile;
2. import a resume and build a master resume/evidence bank;
3. analyze only local code repositories that the user explicitly selects;
4. discover jobs in Iran and internationally;
5. recommend ten Iranian companies while allowing users to add/remove companies;
6. find international remote roles only when the employer explicitly allows the user's country, or onsite/hybrid roles with verified visa sponsorship and/or relocation;
7. tailor a truthful resume and cover letter for a selected job;
8. track applications and follow-ups;
9. identify skill gaps and generate a useful daily learning topic;
10. run daily discovery/report workflows only through a supported, transparent, user-controlled scheduler.

Employment types: full-time and contract. Target seniority should be user-configurable; the initial example profile is mid-level to senior Backend Developer / Software Engineer, but must not be hard-coded as the default for all users.

## Critical constraints

- Do not use Python or FastAPI.
- Prefer TypeScript and Node.js.
- Do not use paid model APIs or require model API keys.
- Do not proxy or bypass Claude/ChatGPT/Codex subscriptions. Use official documented clients, MCP integrations, and authentication only.
- Do not assume a ChatGPT consumer app, Claude Code, or Codex supports a specific kind of unattended scheduled run. Verify current official documentation first. If subscription-based unattended runs are not officially supported, implement a safe queue/reminder/manual-run fallback.
- Do not build a hosted backend as a requirement. Keep personal data local by default.
- Do not read project files until I explicitly register a folder and request a scan.
- Project scanning must be read-only and must exclude secrets and credential files.
- Never fabricate resume facts or job eligibility.
- Never submit applications, send emails/messages, or complete employer forms without my explicit approval for that specific action.
- Do not scrape sites in ways that violate terms, robots policies, access controls, or rate limits. Prefer official career pages, public ATS endpoints/feeds, and permitted sources.
- Do not commit or publish anything to GitHub unless I explicitly ask.

## Architecture expectations

Design the application so that:
- the domain/data layer is independent of Claude, Codex, or any UI;
- the user's data remains portable if they change AI hosts;
- MCP tools expose clear, validated actions to supported hosts;
- the CLI is simple and the project can later add a desktop UI without rewriting the core;
- the scheduler does not pretend a cloud process can read local files;
- job sources are modular and record provenance, retrieval time, and confidence;
- every generated resume claim can be traced to user-provided facts or evidence;
- the user can export and delete their data.

Choose a sensible TypeScript stack and explain trade-offs before implementation. Do not over-engineer microservices. Start with a modular monolith and local embedded storage unless you can justify a better option.

## Required workflow

### Phase 0 — inspect and plan
1. Inspect the repository, installed Node.js/npm versions, operating system, and available AI host tools.
2. Read all specs.
3. Check current official documentation for MCP integration and scheduled execution using the user's existing subscription.
4. Identify any spec conflicts or unsupported assumptions.
5. Give me a phased implementation plan, proposed stack, and exact first milestone.
6. Do not ask me to repeat information already in the specs. Ask only if a decision is truly blocking.

### Phase 1 — working local foundation
Implement and test:
- guided first-run setup;
- local database and migrations;
- candidate profile CRUD;
- configurable job preferences and eligibility rules;
- explicit project-folder registry;
- safe backup/export and restore;
- MCP server and at least one supported host integration;
- clear setup instructions for a fresh clone.

### Phase 2 — project intelligence and evidence
Implement:
- opt-in read-only repository scanning;
- secret exclusions and safe file limits;
- git metadata analysis;
- project summaries and skills evidence;
- user review/edit/approve extracted claims.

### Phase 3 — resume workspace
Implement:
- resume import;
- structured master resume;
- evidence-backed tailored resume drafts;
- cover letter drafts;
- PDF/DOCX export;
- version history and review UI/CLI.

### Phase 4 — job discovery
Implement:
- permitted source connector interface;
- Iranian company recommendation list of ten, editable by the user;
- worldwide international job discovery;
- explicit remote-country eligibility checks;
- sponsorship/relocation evidence for onsite/hybrid international roles;
- full-time/contract filters;
- deduplication, source URLs, timestamps, and confidence labels;
- transparent candidate-fit and opportunity-quality explanations.

### Phase 5 — applications and learning
Implement:
- application tracker and follow-up reminders;
- approval queue for each application;
- skill-gap analysis from relevant job descriptions vs verified candidate evidence;
- practical learning tasks and a daily learning brief.

### Phase 6 — scheduler and distribution
Implement:
- safe daily job discovery/report schedule;
- local scheduling or official AI-host scheduling only when documented and supported;
- manual queue/reminder fallback if AI-host unattended use is unsupported;
- pause/resume and run history;
- cross-platform install/update instructions;
- GitHub Actions CI and release workflow.

## Quality requirements

- strict TypeScript;
- input validation at boundaries;
- tests for business rules, especially remote eligibility and sponsorship;
- database migrations;
- structured logging without leaking private data;
- useful error messages;
- no secrets in logs;
- no real personal data in fixtures;
- accessibility and clear UX;
- Windows, macOS, and Linux support where practical;
- README and docs kept in sync with actual implementation.

## Definition of done for each milestone

For every milestone:
1. implement real functionality, not placeholders;
2. add tests;
3. run formatting, lint, typecheck, tests, and build;
4. explain the commands and results;
5. update the roadmap;
6. list what is implemented and what remains;
7. identify any limitations honestly.

Start with Phase 0 now. Do not begin by dumping a large amount of boilerplate code. Inspect, plan, and then implement Phase 1 in small reviewable steps once the plan is clear.
