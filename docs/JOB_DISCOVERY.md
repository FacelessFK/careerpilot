# Job discovery and company intelligence

## 1. Two separate tracks

### Iran track
The product should maintain a recommended shortlist of ten employers relevant to the user's target roles. The list is dynamic and editable:
- system can suggest and rank companies;
- user can add a company manually;
- user can remove, mute, or pin companies;
- explain why each company is on the list;
- monitor official career pages or permitted feeds.

Do not bake a fixed list of ten companies into the application. Recommendations should be based on current evidence and user preferences.

### International track
Search worldwide. A role is eligible only when its work arrangement fits the user's configured constraints:
- Remote: the job explicitly permits hiring from the user's country or an eligible region that includes it.
- Onsite/hybrid: sponsorship and/or relocation must be explicitly stated or independently verified.
- Unclear: mark `needs_verification` and do not count as fully eligible.
- Regions: a region label (for example "EMEA") counts only when the employer lists its countries or the user has verified it for that employer. Otherwise the role stays `needs_verification`.
- Every eligibility decision stores the source URL, retrieval and last-checked timestamps, and the quoted evidence snippet.

Support full-time and contract.

### Source terms review
Before any connector is built, record a review in `docs/sources/<source>.md`: terms URL, robots policy, permitted use, rate limit, attribution requirements, review date and decision. A connector without an approved review cannot be enabled. For Iran, official company career pages come first; Iranian job boards are added only after their terms allow automated access.

### Candidate sources and preliminary status (2026-12-04)

This is a desk check of public documentation only. Nothing here is a commitment; each source still needs the full review above.

| Source | Kind | What the public docs show | Preliminary status |
|---|---|---|---|
| Manual intake | Pasted text or URL | No automated access | Committed (Phase 3) |
| Company career pages with schema.org `JobPosting` or RSS/Atom | Generic connector | Per-site robots and terms | Committed as a connector type; each site checked before it is enabled |
| Greenhouse Job Board API | ATS | Public GET of a board's jobs without auth; "may be rate limited"; intended for building careers pages ([docs](https://docs.greenhouse.io/job-board.html)) | Likely; full terms review pending |
| Ashby public job posting API | ATS | Public job board endpoint with `workplaceType` (OnSite/Remote/Hybrid) and optional compensation ([docs](https://developers.ashbyhq.com/docs/public-job-posting-api)) | Likely; full terms review pending |
| Lever postings API | ATS | Official docs for the public postings endpoint not confirmed in this check | Unconfirmed |
| Workable, SmartRecruiters, Recruitee, Personio, Teamtailor | ATS | Not yet checked | Unconfirmed |
| Remotive public API | Remote aggregator | Attribution required, at most about 4 calls a day, jobs delayed 24 h, no resubmitting jobs to third-party sites ([terms](https://github.com/remotive-com/remote-jobs-api)) | Likely for personal local use; full review pending |
| We Work Remotely API | Remote aggregator | Terms forbid saving or storing data and building job search services ([terms](https://weworkremotely.com/api-terms-and-guidelines)) | Rejected |
| Iranian job boards (for example Jobinja, Jobvision, IranTalent, Quera, e-Estekhdam) | Iran aggregators | Sites could not be reached from the review environment; terms not read | Not planned for v0.4; review from a network that can reach them, in Persian |

### v0.4 acceptance criteria (measurable)

Source count:
- At least 4 working automated connector types, each with an approved terms review: at least 2 ATS connectors, the generic career-page connector, and at least 1 remote aggregator. If a candidate fails review, another candidate replaces it. If fewer than 4 pass, the release is blocked and the owner decides.
- Manual intake works for any job URL or pasted text, in English and Persian.

Connector quality (each connector):
- Contract tests on recorded fixtures pass on every CI run; an opt-in live smoke test runs weekly.
- At least 95% of fixture jobs map title, employer, canonical URL, location and work arrangement correctly.
- Configured rate limits are never exceeded (tested), and failures are recorded in run history, never retried around blocks.

Eligibility gate (labelled test set of at least 150 job texts, English and Persian, including region-only, contract and sponsorship cases):
- 0 jobs wrongly marked eligible. This is a release blocker.
- At most 10% of truly eligible jobs marked `needs_verification`.
- 100% of decisions carry reasons, source URL, timestamps and, for "eligible", a quoted snippet.

Iran watchlist coverage:
- Before Phase 4 coding, a coverage study of at least 20 Iranian tech employers records each one's career page, robots/terms status and machine-readable format (JSON-LD, ATS, feed, HTML only).
- Every watchlist company shows a coverage status: automated, manual only, or no source.
- Target: at least 7 of the 10 companies in a reference watchlist are monitored automatically. If the study shows this is not feasible within terms, the owner decides between a lower target and declarative per-company "source recipes" (URL plus parsing rules, robots-respecting) maintained in the repo.
- Recommendation ranking shows coverage status, so the user can prefer companies that can be monitored.

International discovery:
- Because ATS feeds are per employer, international coverage comes from a user-confirmed list of employers (host-proposed with sources) plus the remote aggregator.
- Reference profile (backend, mid/senior) with at least 30 international employer boards plus the aggregator: a daily run completes in under 10 minutes on a typical laptop, with every job labelled eligible, ineligible or `needs_verification`.

Daily run:
- Runs with no AI host, records run history, and a second run the same day produces no duplicate jobs or repeat notifications.

## 2. Job record

A normalized job record should include:
- title, employer, location;
- remote/onsite/hybrid/unknown;
- allowed remote countries/regions when known;
- employment type;
- seniority;
- salary range and currency if disclosed;
- sponsorship status: yes/no/unknown;
- relocation status: yes/no/unknown;
- description and requirements;
- source URL, source name, first-seen and last-checked timestamps;
- evidence snippets or structured source fields;
- status and duplicate key.

## 3. Ranking

Keep separate values:
- technical fit;
- seniority fit;
- eligibility status;
- source confidence;
- opportunity quality.

Show reasons and missing information. Do not collapse all dimensions into one unexplained number.

## 4. Source strategy

Prefer:
1. official company career pages;
2. public ATS career pages or feeds where access is permitted;
3. authorized public job APIs/feeds;
4. other sources only when their terms permit the intended use.

Respect rate limits and source terms. No login-wall bypass, CAPTCHA bypass, stealth scraping, or circumvention. Record the canonical source URL and retrieval time.

## 5. Freshness and deduplication

- Deduplicate by source ID and normalized employer/title/location where possible.
- Recheck active listings on a configurable cadence.
- Mark expired/removed listings.
- Preserve the first-seen date and most recent check.
- Do not notify repeatedly about the same unchanged listing.

## 6. Daily output

The daily report should include:
- newly discovered eligible jobs;
- jobs needing eligibility verification;
- strongest matches with reasons;
- company watchlist changes;
- roles excluded and why;
- recommended next action.

A tailored resume draft can be prepared for selected jobs, but must not be submitted without user approval.
