# Resume, evidence bank, and learning engine

## 1. Master profile

The master profile is the source of truth for candidate facts:
- contact details;
- headline and target roles;
- work history and dates;
- education;
- skills and proficiency;
- projects;
- achievements and metrics;
- languages;
- minimal work eligibility and location constraints (no identity or immigration documents).

Each user owns their profile. Do not use the founder's example profile as a default for all users.

### Languages
- Facts are stored once. Dates, numbers, employers, titles and technologies are language-neutral values; descriptive text is stored per locale (`en`, `fa`).
- Each translation records which source text it came from and becomes stale when that text changes.
- A resume version has one locale and direction (English LTR or Persian RTL). Any number of versions can come from one master profile.
- A version cannot be approved while its facts disagree with the master profile or with its other-language counterpart.
- Jalali date display and advanced Persian PDF typography are delivered incrementally. DOCX is the guaranteed Persian export until Persian PDF is complete.

## 2. Evidence bank

Each skill or achievement should be supported by one or more evidence items:
- user-confirmed work experience;
- user-provided resume content;
- approved project analysis;
- public portfolio/GitHub evidence explicitly selected by the user.

Evidence records should include source, date, confidence, and user approval status. AI-inferred claims must remain unapproved until reviewed.

## 3. Safe project analysis

- User explicitly registers a folder.
- Show a scan preview before reading files.
- Read-only; never execute project code.
- Honor `.gitignore` and built-in exclusions.
- Exclude `.env*`, private keys, tokens, certificates, credentials, SSH folders, browser profiles, and OS secrets.
- Limit file sizes, depth, and total bytes.
- Do not follow symlinks outside the registered root.
- Never modify, commit, or push source files.

## 4. Tailoring workflow

Implemented in v0.3: see [RESUME_WORKSPACE.md](RESUME_WORKSPACE.md) for how it works and its limitations.

For each selected job:
1. Parse the job requirements.
2. Compare requirements with verified candidate evidence.
3. Identify strong matches, partial matches, and gaps.
4. Select relevant truthful facts.
5. Draft a tailored resume and optional cover letter.
6. Provide a change summary and claim-to-evidence map.
7. Ask the user to review and approve.
8. Export the approved version.

Never fabricate technologies, employment dates, seniority, degrees, achievements, metrics, or responsibilities. If evidence is missing, ask the user or omit the claim.

## 5. Learning engine

Daily learning topics should be derived from:
- gaps between target job requirements and verified skills;
- repeated requirements across recent relevant listings;
- the user's selected target role and seniority;
- reliable, current technology developments.

Each topic should include:
- why it matters to the user's goals;
- expected outcome;
- prerequisites;
- concise lesson outline;
- practical exercise;
- optional mini-project;
- sources and publication dates when based on current developments.

Prioritize durable fundamentals over hype. Avoid repeating topics without a reason. Track completed and skipped topics.
