# CareerPilot — Claude Code Project Brief

This is the original **product brief and implementation specification** for CareerPilot (it lived in the repository README before implementation started). The user-facing README is now `../README.md`. Paths below are relative to the repository root.

## Product vision

**Your Career. Your AI. Your Computer.**

CareerPilot is an open-source, local-first career agent. A user clones the project from GitHub, runs a guided setup, connects an AI host they already use (initially Claude Code and OpenAI Codex), imports a resume, chooses local project folders, and builds an evidence-backed career profile.

CareerPilot helps the user:
- discover relevant jobs in Iran and internationally;
- manage a shortlist of ten recommended Iranian companies, with the ability to add/remove companies;
- filter international jobs to remote roles that explicitly allow the user's location, or onsite/hybrid roles with verified visa sponsorship and/or relocation;
- support full-time and contract work;
- tailor a resume and cover letter for each selected job;
- track applications and follow-ups;
- identify skill gaps and prepare a daily learning topic based on relevant job demand and credible technology developments.

## Read these documents first

1. `docs/PRD.md` — product requirements and user journeys.
2. `docs/ARCHITECTURE.md` — technical direction and boundaries.
3. `docs/AI_HOSTS_AND_MCP.md` — bring-your-own-AI model and integration constraints.
4. `docs/JOB_DISCOVERY.md` — job sourcing, filters, company selection and ranking.
5. `docs/RESUME_AND_LEARNING.md` — evidence-based resumes and learning recommendations.
6. `docs/SCHEDULER.md` — daily workflows and the no-API constraint.
7. `docs/SECURITY_AND_PRIVACY.md` — local data, project scanning and approval rules.
8. `docs/ROADMAP.md` — implementation phases and acceptance criteria.
9. `CLAUDE.md` and `AGENTS.md` — instructions for coding agents.

## Non-negotiable product constraints

- No paid model API and no required API key.
- Do not proxy, imitate, or bypass a user's AI subscription. Use only official supported AI clients and their documented authentication.
- TypeScript/Node.js is preferred. Do not use Python or FastAPI.
- Local-first personal data storage; no mandatory hosted backend.
- User chooses which local project folders can be scanned.
- Never invent experience, skills, achievements, dates, metrics, work authorization, sponsorship, or relocation support.
- Never submit an application or send a message without explicit user approval.
- A job being remote does not automatically mean it can be performed from every country.
- Do not describe a roadmap item as implemented until it is working and tested.

## How to start

Open this folder in Claude Code and provide the full contents of `PROMPT_FOR_CLAUDE.md`. Claude should first inspect the environment and these specifications, then propose an implementation plan, identify any assumptions that need confirmation, and build in small tested phases.

The user—not this brief—owns the GitHub repository creation and publishing decision.
