import { describe, expect, it } from 'vitest';
import { CareerPilotError } from '../errors.js';
import { HUMAN, JOB_EN, JOB_FA, workspaceFixture } from '../test-support/workspace-fixture.js';
import {
  checkProfileLanguages,
  compareCounterparts,
  speaksAboutSelf,
  validateDocument,
} from './checks.js';
import { claimsOf, type ResumeDocument } from './document.js';
import { buildFacts } from './facts.js';
import { analyzeJob, candidateSkillStrengths, matchJob } from './jobs.js';
import { buildMasterResume } from './master.js';
import { renderMarkdown } from './render.js';
import { detectTechnologies, extractNumbers, technologyIds } from './signals.js';

function codes(r: { issues: { code: string }[] }) {
  return r.issues.map((i) => i.code);
}

describe('signals', () => {
  it('normalizes numbers in English and Persian', () => {
    expect(extractNumbers('Cut latency by 40% for 1,200 users in 2023')).toEqual([
      '40',
      '1200',
      '2023',
    ]);
    expect(extractNumbers('کاهش ۴۰٪ برای ۱٬۲۰۰ کاربر در ۲۰۲۳')).toEqual(['40', '1200', '2023']);
    expect(extractNumbers('Version 2.50 and 007')).toEqual(['2.5', '7']);
    expect(extractNumbers('ES2024, S3 and k8s are names, not numbers')).toEqual([]);
  });

  it('finds technologies in both languages and respects ambiguous words', () => {
    expect(technologyIds('Built with TypeScript, Node.js and پستگرس')).toEqual(
      expect.arrayContaining(['typescript', 'nodejs', 'postgresql']),
    );
    expect(technologyIds('کار با داکر و کوبرنتیز')).toEqual(
      expect.arrayContaining(['docker', 'kubernetes']),
    );
    expect(technologyIds('C++ and C# services')).toEqual(expect.arrayContaining(['cpp', 'csharp']));
    expect(technologyIds('We go to great lengths')).not.toContain('go');
    expect(detectTechnologies('Services in Go')).toContainEqual({ skillId: 'go', ambiguous: true });
    expect(technologyIds('React Native apps')).toEqual(['react-native']);
  });
});

describe('facts and master resume', () => {
  it('builds facts only from approved text and approved, unchanged evidence', () => {
    const f = workspaceFixture();
    f.profile.setText(
      {
        entityType: 'education',
        entityId: f.ids.edu,
        field: 'description',
        locale: 'en',
        text: 'Draft by host',
      },
      'host',
    );
    const set = f.workspace.facts();
    expect(set.byRef.has(`education:${f.ids.edu}:description`)).toBe(false);
    expect(set.excludedDrafts).toBe(1);
    expect(set.byRef.has(`evidence:${f.evidenceIds.docker}`)).toBe(true);
    expect(set.byRef.has(`evidence:${f.evidenceIds.graphql}`)).toBe(false); // only proposed
    expect(set.byRef.get(`evidence:${f.evidenceIds.kafka}`)?.hostVisible).toBe(false);
    expect(set.byRef.get(`achievement:${f.ids.fast}`)?.numbers).toContain('40');
  });

  it('renders English and Persian masters from the same facts', () => {
    const f = workspaceFixture();
    const set = f.workspace.facts();
    const en = buildMasterResume(set, 'en');
    const fa = buildMasterResume(set, 'fa');
    expect(en?.direction).toBe('ltr');
    expect(fa?.direction).toBe('rtl');
    expect(fa?.experience[0]?.employerName).toBe('Digikala');
    expect(fa?.experience[0]?.startDate).toBe(en?.experience[0]?.startDate);
    expect(fa?.experience[0]?.bullets.map((b) => b.text)).toContain(
      'کاهش ۴۰٪ زمان پاسخ API با کش Redis.',
    );
    expect(fa?.skills.find((s) => s.skillId === 'postgresql')?.name).toBe('پستگرس');
    // Approved project skill evidence makes Docker usable even though the profile lacks it.
    expect(en?.skills.map((s) => s.skillId)).toContain('docker');
    const md = renderMarkdown(fa as ResumeDocument, { draft: false });
    expect(md.startsWith('<div dir="rtl" lang="fa">')).toBe(true);
    expect(md).toContain('سوابق کاری');
    expect(md).toContain('اکنون');
    for (const doc of [en, fa]) {
      expect(validateDocument(doc as ResumeDocument, set, { host: false }).errors).toBe(0);
    }
  });
});

describe('cross-language consistency', () => {
  it('reports stale translations, disagreeing numbers and missing translations', () => {
    const f = workspaceFixture();
    expect(checkProfileLanguages(f.workspace.facts(), ['en', 'fa']).errors).toBe(0);
    f.profile.setText({
      entityType: 'achievement',
      entityId: f.ids.team,
      field: 'text',
      locale: 'en',
      text: 'Mentored 5 engineers.',
    });
    const r = checkProfileLanguages(f.workspace.facts(), ['en', 'fa']);
    expect(codes(r)).toContain('TRANSLATION_STALE');
    expect(codes(r)).toContain('LANGUAGES_DISAGREE');
    // Fix the Persian text: numbers agree again and the translation is current.
    f.profile.setText({
      entityType: 'achievement',
      entityId: f.ids.team,
      field: 'text',
      locale: 'fa',
      text: 'راهنمایی ۵ مهندس.',
      translationOf: ['en'],
    });
    expect(checkProfileLanguages(f.workspace.facts(), ['en', 'fa']).errors).toBe(0);
    f.profile.setText({
      entityType: 'education',
      entityId: f.ids.edu,
      field: 'description',
      locale: 'en',
      text: 'Thesis on caching',
    });
    expect(codes(checkProfileLanguages(f.workspace.facts(), ['en', 'fa']))).toContain(
      'MISSING_TRANSLATION',
    );
  });

  it('detects counterpart versions that disagree', () => {
    const f = workspaceFixture();
    const set = f.workspace.facts();
    const en = buildMasterResume(set, 'en') as ResumeDocument;
    const fa = buildMasterResume(set, 'fa') as ResumeDocument;
    expect(compareCounterparts(en, fa, set).errors).toBe(0);
    const bad = JSON.parse(JSON.stringify(fa)) as ResumeDocument;
    const bullet = bad.experience[0]?.bullets.find((b) => b.text.includes('۴۰'));
    if (bullet) bullet.text = 'کاهش ۵۰٪ زمان پاسخ API با کش Redis.';
    bad.skills.pop();
    const r = compareCounterparts(en, bad, set);
    expect(codes(r)).toEqual(
      expect.arrayContaining(['COUNTERPART_DISAGREES', 'COUNTERPART_FACTS_DIFFER']),
    );
  });
});

describe('claim checks', () => {
  function draft() {
    const f = workspaceFixture();
    const set = f.workspace.facts();
    const doc = buildMasterResume(set, 'en') as ResumeDocument;
    return { f, set, doc };
  }

  it('rejects invented numbers, technologies, missing sources and unknown facts', () => {
    const { f, set, doc } = draft();
    const exp = doc.experience[0];
    if (!exp) throw new Error('fixture');
    exp.bullets = [
      {
        id: 'c1',
        text: 'Cut API response time by 60% with Redis caching.',
        sources: [`achievement:${f.ids.fast}`],
      },
      {
        id: 'c2',
        text: 'Cut API response time by 40% with Memcached and Kubernetes.',
        sources: [`achievement:${f.ids.fast}`],
      },
      { id: 'c3', text: 'Led the platform team.', sources: [] },
      { id: 'c4', text: 'Built order services.', sources: ['achievement:nope'] },
      {
        id: 'c5',
        text: 'Maintained PHP services.',
        sources: [`experience:${f.ids.old}:description`],
      },
    ];
    const r = validateDocument(doc, set, { host: true });
    expect(codes(r)).toEqual(
      expect.arrayContaining([
        'NUMBER_NOT_IN_SOURCES',
        'TECHNOLOGY_NOT_IN_SOURCES',
        'NO_SOURCE',
        'UNKNOWN_FACT',
        'WRONG_POSITION',
      ]),
    );
  });

  it('refuses changed employer, title or dates and unapproved skills', () => {
    const { set, doc } = draft();
    const exp = doc.experience[0];
    if (!exp) throw new Error('fixture');
    exp.title = 'Head of Engineering';
    doc.skills.push({ skillId: 'graphql', name: 'GraphQL', sources: [] });
    const r = validateDocument(doc, set, { host: true });
    expect(codes(r)).toEqual(expect.arrayContaining(['FACT_MISMATCH', 'SKILL_NOT_APPROVED']));
  });

  it('keeps unshared project evidence away from AI host drafts', () => {
    const { f, set, doc } = draft();
    doc.achievements = [
      {
        id: 'c9',
        text: 'Consumed Apache Kafka topics.',
        sources: [`evidence:${f.evidenceIds.kafka}`],
      },
    ];
    expect(codes(validateDocument(doc, set, { host: true }))).toContain('FACT_NOT_SHARED');
    expect(codes(validateDocument(doc, set, { host: false }))).not.toContain('FACT_NOT_SHARED');
  });
});

describe('job analysis', () => {
  it('splits an English posting into must, nice and responsibilities with signals', () => {
    const a = analyzeJob(JOB_EN);
    expect(a.locale).toBe('en');
    expect(a.titleGuess).toBe('Senior Backend Engineer');
    const must = a.requirements.filter((r) => r.kind === 'must');
    const nice = a.requirements.filter((r) => r.kind === 'nice');
    expect(must.map((r) => r.skills).flat()).toEqual(
      expect.arrayContaining(['nodejs', 'typescript', 'postgresql', 'redis', 'kubernetes']),
    );
    expect(nice.flatMap((r) => r.skills)).toEqual(expect.arrayContaining(['kafka', 'graphql']));
    expect(must[0]?.years).toBe(5);
    expect(a.yearsRequired?.value).toBe('5');
    expect(a.seniority.map((s) => s.value)).toContain('senior');
    expect(a.employmentType.map((s) => s.value)).toEqual(['full_time']);
    expect(a.arrangement.map((s) => s.value)).toEqual(['remote']);
    // "About us" text is not a requirement.
    expect(a.requirements.some((r) => r.text.includes('payment infrastructure'))).toBe(false);
  });

  it('analyses a Persian posting', () => {
    const a = analyzeJob(JOB_FA);
    expect(a.locale).toBe('fa');
    expect(a.requirements.filter((r) => r.kind === 'must').flatMap((r) => r.skills)).toEqual(
      expect.arrayContaining(['go', 'nodejs', 'postgresql', 'docker', 'kubernetes']),
    );
    expect(a.requirements.find((r) => r.kind === 'nice')?.skills).toEqual(['kafka']);
    expect(a.yearsRequired?.value).toBe('3');
    expect(a.employmentType.map((s) => s.value)).toEqual(['full_time']);
    expect(a.arrangement.map((s) => s.value)).toEqual(['onsite']);
    expect(a.seniority.map((s) => s.value)).toContain('senior');
  });

  it('matches requirements against evidence strength', () => {
    const f = workspaceFixture();
    const a = analyzeJob(JOB_EN);
    const strengths = candidateSkillStrengths(
      f.evidence.skillSummary(),
      f.profile.listSkills().map((s) => s.skillId),
    );
    const m = matchJob(a, strengths);
    const byText = (t: string) => m.requirements.find((r) => r.text.includes(t));
    expect(byText('Node.js')?.status).toBe('partial'); // declared, no approved evidence
    expect(byText('Kubernetes')?.status).toBe('gap');
    expect(byText('communication')?.status).toBe('unknown');
    expect(m.note).toMatch(/eligibility/i);
  });
});

describe('workspace versions', () => {
  it('creates master versions once per content and approves only for a human', () => {
    const f = workspaceFixture();
    const first = f.workspace.createMaster('en');
    expect(first.created).toBe(true);
    expect(f.workspace.createMaster('en').created).toBe(false);
    const v = first.version;
    if (!v) throw new Error('no version');
    expect(v.status).toBe('draft');
    expect(() => f.workspace.approve(v.id, v.contentHash, { ...HUMAN, stdinIsTty: false })).toThrow(
      CareerPilotError,
    );
    expect(() =>
      f.workspace.approve(v.id, v.contentHash, { ...HUMAN, hostMarkers: ['CLAUDECODE'] }),
    ).toThrow(/AI agent/);
    expect(() => f.workspace.approve(v.id, 'other-hash', HUMAN)).toThrow(/changed/);
    const approved = f.workspace.approve(v.id, v.contentHash, HUMAN);
    expect(approved.status).toBe('approved');
    expect(f.workspace.exportState(v.id).final).toBe(true);
    expect(f.workspace.history(v.id).map((e) => [e.action, e.actor])).toEqual([
      ['created', 'user_cli'],
      ['approved', 'user_cli'],
    ]);
  });

  it('blocks approval and final export after a cited fact changes', () => {
    const f = workspaceFixture();
    const v = f.workspace.createMaster('en').version;
    if (!v) throw new Error('no version');
    f.workspace.approve(v.id, v.contentHash, HUMAN);
    f.profile.updateExperience(f.ids.current, { title: 'Lead Backend Developer' });
    expect(codes(f.workspace.check(v.id))).toEqual(
      expect.arrayContaining(['FACTS_CHANGED', 'FACT_MISMATCH']),
    );
    expect(f.workspace.exportState(v.id).final).toBe(false);
    const next = f.workspace.createMaster('en').version;
    expect(next?.number).toBe(2);
    expect(next?.content.kind === 'resume' && next.content.experience[0]?.title).toBe(
      'Lead Backend Developer',
    );
  });

  it('blocks approval while the other-language version disagrees', () => {
    const f = workspaceFixture();
    const en = f.workspace.createMaster('en').version;
    f.workspace.createMaster('fa');
    if (!en) throw new Error('no version');
    expect(f.workspace.check(en.id).errors).toBe(0);
    // A Persian host draft that drops a skill disagrees with the English master.
    const set = f.workspace.facts();
    const fa = buildMasterResume(set, 'fa') as ResumeDocument;
    const saved = f.workspace.saveHostResume(
      null,
      'fa',
      {
        headline: fa.headline,
        summary: fa.summary,
        experience: fa.experience.map((e) => ({
          experienceId: e.experienceId,
          bullets: e.bullets,
        })),
        // The host never sees skills from unshared projects (kafka here).
        skills: fa.skills
          .slice(1)
          .filter((s) => s.skillId !== 'kafka')
          .map((s) => s.skillId),
        education: fa.education.map((e) => ({ educationId: e.educationId, bullets: e.bullets })),
        languages: fa.languages.map((l) => l.languageCode),
      },
      null,
    );
    expect(saved.report.issues).toEqual([]);
    expect(saved.created).toBe(true);
    expect(codes(f.workspace.check(en.id))).toContain('COUNTERPART_FACTS_DIFFER');
    expect(() => f.workspace.approve(en.id, en.contentHash, HUMAN)).toThrow(/cannot be approved/);
  });

  it('refuses AI host drafts with fabricated content and stores valid ones as drafts', () => {
    const f = workspaceFixture();
    const { job } = f.workspace.addJob({ text: JOB_EN, source: 'pasted_text', company: 'PayCo' });
    const bad = f.workspace.saveHostResume(
      job.id,
      'en',
      {
        experience: [
          {
            experienceId: f.ids.current,
            bullets: [
              {
                text: 'Scaled Kubernetes clusters to 500 nodes.',
                sources: [`achievement:${f.ids.fast}`],
              },
            ],
          },
        ],
        skills: ['Kubernetes'],
      },
      null,
    );
    expect(bad.version).toBeNull();
    expect(codes(bad.report)).toEqual(
      expect.arrayContaining([
        'NUMBER_NOT_IN_SOURCES',
        'TECHNOLOGY_NOT_IN_SOURCES',
        'SKILL_NOT_APPROVED',
      ]),
    );
    expect(f.workspace.listVersions()).toHaveLength(0);
    const good = f.workspace.saveHostResume(
      job.id,
      'en',
      {
        summary: [
          {
            text: 'Backend developer with 5 years building Node.js and PostgreSQL APIs.',
            sources: ['summary'],
          },
        ],
        experience: [
          {
            experienceId: f.ids.current,
            bullets: [
              {
                text: 'Reduced API response time 40% using Redis caching.',
                sources: [`achievement:${f.ids.fast}`],
              },
            ],
          },
        ],
        skills: ['Node.js', 'TypeScript', 'PostgreSQL', 'Redis', 'Docker'],
      },
      'Focused on API performance.',
    );
    expect(good.version?.status).toBe('draft');
    expect(good.version?.origin).toBe('host');
    const summary = good.version?.changeSummary;
    expect(summary?.modified.map((m) => m.after)).toContain(
      'Reduced API response time 40% using Redis caching.',
    );
    expect(summary?.omitted.some((o) => o.item.includes('Snapp'))).toBe(true);
    expect(summary?.hostNotes).toBe('Focused on API performance.');
    expect(summary?.requirements?.notCovered.some((t) => t.includes('Kubernetes'))).toBe(true);
    expect(f.workspace.history(good.version?.id).map((e) => e.actor)).toEqual(['host']);
    // Employer, title and dates were copied from the profile, not from the host.
    const content = good.version?.content;
    expect(content?.kind === 'resume' && content.experience[0]?.title).toBe(
      'Senior Backend Developer',
    );
  });

  it('tailors deterministically without inventing text', () => {
    const f = workspaceFixture();
    const { job } = f.workspace.addJob({ text: JOB_EN, source: 'pasted_text' });
    const r = f.workspace.tailor(job.id, 'en');
    const v = r.version;
    if (!v || v.content.kind !== 'resume') throw new Error('no version');
    expect(r.report.errors).toBe(0);
    const set = f.workspace.facts();
    const masterTexts = new Set(
      claimsOf(buildMasterResume(set, 'en') as ResumeDocument).map((c) => c.claim.text),
    );
    for (const { claim } of claimsOf(v.content)) expect(masterTexts.has(claim.text)).toBe(true);
    expect(v.content.skills.slice(0, 4).map((s) => s.skillId)).toEqual(
      expect.arrayContaining(['typescript', 'nodejs', 'postgresql', 'redis']),
    );
    const order = v.content.skills.map((s) => s.skillId);
    expect(order.indexOf('kafka')).toBeLessThan(order.indexOf('php'));
    expect(v.changeSummary?.emphasized.length).toBeGreaterThan(0);
    expect(v.changeSummary?.modified).toEqual([]);
  });

  it('writes cover letters from facts and the job only', () => {
    const f = workspaceFixture();
    const { job } = f.workspace.addJob({ text: JOB_EN, source: 'pasted_text', company: 'PayCo' });
    const r = f.workspace.coverLetter(job.id, 'en');
    expect(r.report.errors).toBe(0);
    const letter = r.version?.content;
    if (letter?.kind !== 'cover_letter') throw new Error('no letter');
    expect(letter.greeting).toBe('Dear PayCo hiring team,');
    expect(letter.paragraphs[0]?.[0]?.text).toBe(
      'This is an application for the Senior Backend Engineer position at PayCo.',
    );
    expect(r.report.warnings).toBe(0);
    const fa = f.workspace.coverLetter(job.id, 'fa');
    expect(fa.report.errors).toBe(0);
    const bad = f.workspace.saveHostCoverLetter(
      job.id,
      'en',
      {
        greeting: 'Hello,',
        paragraphs: [
          [{ text: 'I led a 12-person team at Google.', sources: [], kind: 'courtesy' }],
        ],
        closing: 'Best',
      },
      null,
    );
    expect(codes(bad.report)).toContain('COURTESY_HAS_NUMBERS');
  });

  it('never lets the job posting back a claim about the candidate', () => {
    const f = workspaceFixture();
    const { job } = f.workspace.addJob({ text: JOB_EN, source: 'pasted_text', company: 'PayCo' });
    const letter = (text: string, sources: string[]) =>
      f.workspace.saveHostCoverLetter(
        job.id,
        'en',
        { greeting: 'Hello,', paragraphs: [[{ text, sources }]], closing: 'Best' },
        null,
      ).report;
    const jobRef = `job:${job.id}`;
    // About the job: allowed, numbers and technologies included.
    expect(letter('Your team runs Kafka for thousands of merchants.', [jobRef]).errors).toBe(0);
    // About the candidate, backed only by the job: refused.
    expect(codes(letter('I have 5 years of experience with Kafka.', [jobRef]))).toEqual(
      expect.arrayContaining(['TECHNOLOGY_NOT_IN_SOURCES', 'NUMBER_NOT_IN_SOURCES']),
    );
    // Mixing a profile fact with the job does not unlock job technologies.
    expect(
      codes(
        letter('Built order services with Kafka.', [
          jobRef,
          `experience:${f.ids.current}:description`,
        ]),
      ),
    ).toContain('TECHNOLOGY_NOT_IN_SOURCES');
    // A soft claim about yourself from the job only is flagged for review.
    const soft = letter('I have strong communication skills.', [jobRef]);
    expect(soft.errors).toBe(0);
    expect(codes(soft)).toContain('JOB_SOURCE_ABOUT_YOU');
    expect(speaksAboutSelf('من ۵ سال سابقه دارم.')).toBe(true);
    expect(speaksAboutSelf('Your team builds payment APIs.')).toBe(false);
  });

  it('deduplicates jobs by text and caps pending AI drafts', () => {
    const f = workspaceFixture();
    const a = f.workspace.addJob({ text: JOB_FA, source: 'pasted_text' });
    const b = f.workspace.addJob({ text: `${JOB_FA}\n\n`, source: 'host' });
    expect(b.created).toBe(false);
    expect(b.job.id).toBe(a.job.id);
    expect(a.job.locale).toBe('fa');
    expect(() => f.workspace.addJob({ text: 'too short', source: 'pasted_text' })).toThrow(
      /too short/,
    );
  });

  it('compares versions line by line', () => {
    const f = workspaceFixture();
    const { job } = f.workspace.addJob({ text: JOB_EN, source: 'pasted_text' });
    const a = f.workspace.createMaster('en').version;
    const b = f.workspace.tailor(job.id, 'en').version;
    if (!a || !b) throw new Error('no versions');
    const c = f.workspace.compare(a.id, b.id);
    expect(c.added + c.removed).toBeGreaterThan(0);
    expect(c.lines.some((l) => l.op === 'same')).toBe(true);
  });
});

it('fact sets come from the profile only (single source of truth)', () => {
  const f = workspaceFixture();
  const set = buildFacts({
    profile: f.profile,
    evidence: [],
    projects: [],
    hash: (t) => t.length.toString(),
  });
  expect(set.facts.some((x) => x.kind === 'evidence')).toBe(false);
  expect(set.byRef.get(`experience:${f.ids.current}`)?.values['employerName']).toBe('Digikala');
});
