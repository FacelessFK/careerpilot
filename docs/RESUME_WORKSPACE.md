# Resume workspace (v0.3)

The resume workspace turns your approved profile and evidence into resumes and cover letters, in English and Persian, for one job at a time. Nothing in it can add a fact that is not already in your profile, and nothing becomes final until you approve it yourself in your own terminal.

This guide covers what v0.3 does, how to use it, and what it cannot do yet. For every command and option, see [CLI.md](CLI.md). For the AI host tools, see [AI_HOSTS_AND_MCP.md](AI_HOSTS_AND_MCP.md).

## 1. Where facts come from

A resume sentence may only use **facts**. A fact is one of:

| Fact | Reference | Comes from |
|---|---|---|
| Contact details | `contact` | `profile set` |
| Headline, summary | `headline`, `summary` | `profile text` |
| A position | `experience:<id>` | `experience add` (employer, title, dates, type, place) |
| A position's description | `experience:<id>:description` | `experience add --description` or `text set experience <id> description` |
| An achievement | `achievement:<id>` | `achievement add` |
| Education | `education:<id>`, `education:<id>:description` | `education add` |
| A skill | `skill:<skillId>` | `skill add`, or approved skill evidence |
| A spoken language | `language:<code>` | `language set` |
| Approved evidence | `evidence:<id>` | `careerpilot review` (Phase 2) |

Only approved text is used. A Persian translation that is out of date compared with the English text (or the other way round) cannot be cited until you update it. Proposed, rejected or edited-since-approval evidence is never a fact.

Each fact carries the **numbers** and **technologies** it contains. A sentence that cites a fact may only contain those numbers and technologies. This is how CareerPilot catches "40%" turning into "60%", or "Redis" turning into "Redis and Kafka", whoever wrote the sentence.

## 2. Workflow

```bash
# 1. Build the master resume (English, Persian or both).
careerpilot resume master --locale all

# 2. Add a job by hand: pasted text, a saved file, or one URL.
careerpilot jobs add --file ~/Downloads/backend-engineer.txt --company "Acme"
careerpilot jobs add --url https://jobs.example.com/backend-engineer
careerpilot jobs add            # paste the text, then a line with END

# 3. See the requirements and how your profile fits.
careerpilot jobs show <job>

# 4. Tailor: without AI (your own sentences, reordered), or ask your AI host.
careerpilot resume tailor <job> --locale en
careerpilot cover-letter create <job> --locale en

# 5. Read it: every sentence with the facts behind it, and the change summary.
careerpilot resume view <version>
careerpilot resume diff <master-version> <tailored-version>
careerpilot resume check <version>

# 6. Approve it yourself (interactive terminal only), then export.
careerpilot resume review <version>
careerpilot resume export <version> --format docx
```

Version ids can be shortened to their first 4 or more characters, as everywhere in the CLI.

### Tailoring without AI

`resume tailor` and `cover-letter create` work with no AI at all. They keep your own approved sentences word for word and change only the selection and order: skills named by the job come first, bullets that mention the job's technologies move up (at most 6 per position), and the skills section moves to the top when the job asks for several of your skills. The cover letter is a short template built from the job title, the company and your matching skills and achievements.

### Tailoring with an AI host

Ask Claude Code or Codex to tailor your resume. The host calls `get_tailoring_context`, writes sentences that cite fact references, and saves them with `propose_resume_draft` or `propose_cover_letter_draft`. CareerPilot copies employer, title, dates, education and language levels from your profile (the host cannot change them) and checks every sentence. A draft with errors is not saved at all; the host gets the list of problems. A saved draft is a draft like any other: you review it in your terminal.

The host sees only facts it is allowed to see: evidence from projects you have not shared (`projects share`, default `none`) is left out of the context, cannot be cited, and versions that cite it are not shown to the host.

## 3. Checks

`resume check`, `review` and export run the same checks. Errors block approval; warnings are shown for you to judge.

Errors:
- a sentence cites nothing, or cites a fact that does not exist or is not approved;
- a number or technology that is not in the cited facts;
- a bullet under one position that cites another position's facts;
- a skill that is not in your profile or approved evidence;
- a copied fact (employer, title, dates, contact, education, language level) that no longer matches the profile;
- a cited fact whose other-language text is out of date, or whose English and Persian texts disagree (different numbers or technologies);
- the English and Persian versions of the same document disagree: they list different positions, education entries, skills, languages or projects, or sentences citing the same facts contain different numbers or technologies;
- facts changed since the version was made;
- an AI host cited evidence from a project not shared with AI hosts;
- in a cover letter: a "courtesy" sentence (greeting, thanks) that contains a number or technology; a sentence that cites only the job posting and names a technology or number from it while speaking about you.

Warnings:
- ambiguous technology words (Go, React, Swift, Rust and similar) that may be ordinary words;
- project evidence placed under an employer (make sure it does not imply the work was done there);
- a Persian sentence translated from facts that exist only in English (check the translation);
- a cover-letter sentence that speaks about you but cites only the job posting;
- a sentence has no counterpart citing the same facts in the other-language version.

What the checks **cannot** do: judge meaning. "Led the team" and "was on the team" contain the same numbers and technologies. That is why every version needs your review, and why `view` shows the sentence next to the facts it cites.

## 4. Versions, review and approval

Every save creates a new, immutable version (the database refuses changes to a stored version's content). A version is `draft`, `approved` or `rejected`, and every decision is written to an append-only history (`resume history`).

`resume review`:
- refuses to run without an interactive terminal, and inside AI agent sessions (Claude Code, Codex and similar markers in the environment);
- shows the whole version, the facts behind each sentence, the change summary and the checks;
- re-runs the checks; any error blocks approval;
- asks you to type a random code shown on screen, and approves exactly the content you saw (bound to its hash).

No MCP tool can approve, reject, reopen or export. `resume reopen` returns a version to draft.

## 5. Export

| Format | English | Persian |
|---|---|---|
| Markdown (`md`) | yes | yes (wrapped in `dir="rtl"`) |
| DOCX (`docx`) | yes | yes: right-to-left paragraphs, Persian font for Persian text, Latin font for English words |
| PDF (`pdf`) | yes (standard Helvetica, Western European characters only) | experimental only, see [spikes/PERSIAN_PDF.md](spikes/PERSIAN_PDF.md) |

- An export is **final** only when the version is approved, its content still matches what you approved, and its checks still pass. Otherwise the file is marked "DRAFT - not approved" and its name ends in `-draft`.
- Files go to the `documents` folder in your data directory (private permissions), or to `--output` (a file or a folder). Existing files are never overwritten.
- `--calendar persian` shows full dates in Persian documents in the Jalali calendar.
- Exports are recorded in the version history. CareerPilot never sends a file anywhere.

## 6. Manual job intake

- **Pasted text** and **files** (`.txt`, `.md`, `.html`, `.docx`, text-based `.pdf`) are read locally.
- **One URL** is fetched once, when you run the command: `http` or `https` only; no user name or password in the URL; addresses on this computer or the local network are refused on every redirect; at most 5 redirects, 2 MB and 20 seconds. Pages behind a login (401/403) are not worked around: save the page and use `--file`. Structured job data (`JobPosting`) is preferred when the page has it.
- AI hosts can add a posting only as text (`add_job_posting`); CareerPilot never fetches a URL for an AI host.
- The same text is stored once. Job text is untrusted: it is shown to AI hosts with a warning and is never treated as instructions.

The analysis finds requirement lines (English and Persian headings and bullets), technologies, years of experience, seniority, employment type and work arrangement, each with its line number. Fit is one of strong (verified evidence), partial (a profile skill or weaker evidence), gap or unknown (no technology recognised: judge it yourself).

## 7. Known limitations (v0.3)

- Checks compare numbers, technologies and fact references, not meaning. Your review is the final check.
- Technology detection uses CareerPilot's catalog plus your own skills; a technology outside both is not caught as invented. Ambiguous words only warn.
- Employer names, titles and institution names are stored once (not per language); a Persian resume shows them as entered.
- English PDF uses the PDF standard fonts: characters outside Western European text are refused with a message (use DOCX).
- Persian PDF is an experimental spike and is never final; DOCX is the supported Persian format.
- Job analysis is rule-based. Requirements written as prose, unusual headings or images are not found; "unknown" requirements must be judged by you.
- Work-location eligibility, sponsorship and relocation are not checked in v0.3 (Phase 4).
- URL intake checks addresses before connecting; a DNS answer that changes between the check and the connection (DNS rebinding) is not fully excluded.
- No automated job discovery, connectors, scheduling or application tracking in this version.
