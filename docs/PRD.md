# Product Requirements Document (PRD)

## 1. Product summary

CareerPilot is an open-source, local-first career agent for developers. It combines a structured career profile, selected-project analysis, job discovery, resume tailoring, application tracking, and skill-gap learning workflows.

The user brings their own AI host and subscription. CareerPilot provides local data, deterministic business logic, and integrations such as MCP. It must not depend on paid model APIs.

## 2. Target audience

- Software engineers and developers looking for a new role.
- Mid-level through senior candidates, with seniority configurable.
- People applying in Iran and/or internationally.
- Users who want control over private resumes and source code.

## 3. Core user journey

1. Clone the public repository and run guided setup.
2. Choose a supported AI host and connect it using official documented setup.
3. Import a resume and create a structured candidate profile.
4. Select local project folders for opt-in analysis.
5. Review project summaries and evidence-backed skills.
6. Configure target roles, seniority, countries, employment types, resume languages (English and/or Persian), and minimal work eligibility.
7. Discover and rank relevant jobs.
8. Review a job and generate a tailored resume/cover letter.
9. Approve and submit an application manually or through a separately approved supported action.
10. Receive a daily job report and a practical learning topic.

## 4. Markets and job preferences

### Iran
- Maintain a recommended shortlist of ten relevant Iranian employers.
- The system may suggest and rank companies using transparent criteria such as engineering relevance, hiring activity, role fit, and source reliability.
- The user can add, remove, pin, mute, and replace companies.
- Support full-time and contract roles.
- Do not hard-code a permanent top-ten list into the product. Recommendations are proposed with cited sources and take effect only after the user confirms them.
- Monitor official company career pages first. Other Iranian sources are added only after a terms-of-service review.

### International
Search worldwide, including but not limited to Europe, Canada, and the United States.
- Remote roles are eligible only if the employer explicitly allows employment from the candidate's country or clearly states the permitted country/region includes it.
- Onsite/hybrid roles are eligible only when visa sponsorship and/or relocation is explicitly offered or verified.
- If work location, sponsorship, or relocation is unclear, mark `needs_verification`; do not silently treat it as eligible.
- A region label (for example "EMEA" or "Europe") counts only when the employer states which countries it covers or the user has verified it; otherwise the role stays `needs_verification`.
- Record the source URL, retrieval and last-checked timestamps, and the quoted evidence for every eligibility decision.
- Support full-time and contract roles.
- "Remote" does not mean "work from anywhere."

## 5. Roles and seniority

Initial example roles:
- Backend Developer
- Software Engineer

Initial example seniority:
- Mid-level
- Senior

All roles and seniority settings must be editable per user.

## 6. Job evaluation

Keep separate dimensions:
- Candidate fit: skills, verified evidence, role scope, seniority.
- Eligibility: country/work-location permission, sponsorship/relocation, employment type.
- Opportunity quality: source reliability, employer credibility, compensation transparency, recency, and role clarity.

Eligibility must be a gate, not a small score penalty. A high skill match cannot override an ineligible location. Provide an explanation and evidence for each decision.

## 7. Resume tailoring

- Maintain one master resume/profile.
- Tailor a copy for each selected job.
- Map each claim to user-provided facts or approved project evidence.
- Highlight missing evidence rather than inventing it.
- Preserve the user's actual dates, titles, technologies, outcomes, and metrics.
- Produce a change summary explaining what was emphasized or omitted.
- Keep version history and allow user review before export/submission.

### Languages
- Support English (LTR) and Persian (RTL) resumes and cover letters from the first resume release.
- Generate multiple resume versions, in either language, from one master profile.
- Keep facts consistent across languages: dates, numbers, employers, titles and technologies come from one source of truth, and a version cannot be approved while its languages disagree.
- Jalali date display and advanced Persian PDF typography may be delivered incrementally; DOCX is the guaranteed Persian format until Persian PDF is complete.

## 8. Learning recommendations

Daily learning topics should be based on:
- skill gaps against target roles;
- repeated requirements in relevant job descriptions;
- the user's current skill level and learning goals;
- credible developments in relevant technologies.

Each daily topic should include why it matters, prerequisites, a short explanation, a practical exercise, and a suggested project/application. Separate stable skills from short-lived technology news.

## 9. Applications

Track:
- saved;
- reviewing;
- ready for approval;
- submitted;
- interview;
- rejected;
- offer;
- withdrawn.

Never submit an application or send a message without explicit user approval. Keep the final submitted materials and source URL.

Approval is always given by the user in an interactive CareerPilot command, never by an AI agent or an MCP tool call.

## 10. Work eligibility data

Collect only what eligibility checks need: the country the user will work from, countries where they already have the right to work, whether they need sponsorship, and relocation willingness and target countries. Never ask for or store passport numbers, national ID numbers, visa or permit numbers, or immigration documents. Do not send work-eligibility details to the AI host by default; share eligibility results and reasons instead.

## 11. Releases

- v0.1: local foundation, database and candidate profile.
- v0.2: project intelligence, repository scanning, evidence bank and resume import.
- v0.3: resume workspace, tailoring and manual job intake (internal alpha).
- v0.4: first public release, including automated job discovery and daily local collection.
- v0.5: application tracking and learning agent.
- v1.0: complete scheduling, notifications and stable distribution.

The first public release must include: candidate profile and evidence-based skills; local repository analysis; resume import and tailored resume generation; manual job intake; basic automated job discovery; ten dynamically recommended Iranian companies with user-managed additions; international eligibility filters (remote-country restrictions, verified sponsorship/relocation); and full-time and contract filters.

## 12. Non-functional requirements

- Local-first, portable data; one profile per data directory.
- Node.js 24.15.0 or later; installation tested on Windows, macOS and Linux.
- Install with `git clone`, `npm install`, `npm run setup`.
- Daily job collection, deduplication, storage and eligibility checks work without any AI host.
- Encryption at rest relies on OS disk encryption initially, and the docs say so.
- No mandatory cloud account or hosted backend.
- No paid model API.
- Simple onboarding for non-expert users.
- Secure project scanning.
- Cross-platform support where practical.
- Accessible CLI initially; desktop UI may follow.
- Export/backup and deletion of user data.
- Explainable matching and transparent source provenance.
