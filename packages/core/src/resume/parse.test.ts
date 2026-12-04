import { describe, expect, it } from 'vitest';
import { catalogMentions, findDateRange, parseResume, splitRole } from './parse.js';

const source = { importId: 'imp1', fileName: 'resume.md', contentHash: 'abcdef0123456789abcdef' };

const english = `# Sara Ahmadi
sara@example.com | +98 912 345 6789 | https://github.com/sara

## Summary
Backend developer.

## Experience
### Senior Backend Developer at Digikala
Mar 2021 – Present
- Built order services in Go and PostgreSQL with Kafka.

### Backend Developer — Cafe Bazaar (01/2018 - 02/2021)
- Node.js and Redis caching.

## Education
B.Sc. Computer Engineering, Sharif University of Technology, 2013 - 2017

## Skills
Languages: TypeScript, Go, Python
Tools: Docker, Kubernetes, Some Internal Tool

## Languages
English (C1), Persian (native)
`;

const persian = `# سارا احمدی
sara@example.com

## سوابق کاری
برنامه‌نویس ارشد بک‌اند در دیجی‌کالا
فروردین ۱۴۰۰ تا اکنون
- توسعه سرویس‌ها با پایتون و جنگو و PostgreSQL

## تحصیلات
کارشناسی مهندسی کامپیوتر، دانشگاه صنعتی شریف

## مهارت‌ها
پایتون، جنگو، داکر

## زبان‌ها
انگلیسی C1
`;

describe('parseResume (English)', () => {
  const parsed = parseResume(english, source);
  const byTarget = (t: string) => parsed.proposals.filter((p) => p.profileUpdate?.target === t);

  it('detects language and sections', () => {
    expect(parsed.locale).toBe('en');
    expect(parsed.sections.map((s) => s.section)).toEqual([
      'contact',
      'summary',
      'experience',
      'education',
      'skills',
      'languages',
    ]);
  });

  it('extracts contact details with a line reference', () => {
    const [contact] = byTarget('contact');
    expect(contact?.profileUpdate).toMatchObject({
      target: 'contact',
      fullName: 'Sara Ahmadi',
      email: 'sara@example.com',
      phone: '+98 912 345 6789',
      links: [{ label: 'GitHub', url: 'https://github.com/sara' }],
    });
    expect(contact?.source).toMatchObject({
      type: 'resume',
      importId: 'imp1',
      path: 'resume.md',
      line: 1,
    });
  });

  it('extracts experience with dates and keeps the original date text', () => {
    const exps = byTarget('experience').map((p) => p.profileUpdate);
    expect(exps).toEqual([
      expect.objectContaining({
        title: 'Senior Backend Developer',
        employerName: 'Digikala',
        startDate: '2021-03',
        current: true,
        dateText: 'Mar 2021 – Present',
      }),
      expect.objectContaining({
        title: 'Backend Developer',
        employerName: 'Cafe Bazaar',
        startDate: '2018-01',
        endDate: '2021-02',
        current: false,
      }),
    ]);
  });

  it('extracts education, languages and skills', () => {
    expect(byTarget('education')[0]?.profileUpdate).toMatchObject({
      institution: 'Sharif University of Technology',
      degree: 'B.Sc. Computer Engineering',
      startDate: '2013',
      endDate: '2017',
    });
    expect(byTarget('language').map((p) => p.profileUpdate)).toEqual([
      expect.objectContaining({ languageCode: 'en', proficiency: 'c1' }),
      expect.objectContaining({ languageCode: 'fa', proficiency: 'native' }),
    ]);
    const skills = parsed.proposals.filter((p) => p.kind === 'skill');
    const listed = skills
      .filter((s) => s.source.reference === 'skills section')
      .map((s) => s.skillId);
    expect(listed).toEqual(
      expect.arrayContaining(['typescript', 'go', 'python', 'docker', 'kubernetes']),
    );
    const custom = skills.find((s) => s.skillId === 'custom:some-internal-tool');
    expect(custom?.confidence).toBe('low');
    const mentioned = skills
      .filter((s) => s.source.reference === 'experience section')
      .map((s) => s.skillId);
    expect(mentioned).toEqual(expect.arrayContaining(['postgresql', 'kafka', 'nodejs', 'redis']));
    expect(skills.every((s) => s.basis === 'observed')).toBe(true);
  });

  it('uses stable dedupe keys tied to the file content', () => {
    const again = parseResume(english, { ...source, importId: 'imp2' });
    expect(again.proposals.map((p) => p.dedupeKey)).toEqual(
      parsed.proposals.map((p) => p.dedupeKey),
    );
  });
});

describe('parseResume (Persian)', () => {
  const parsed = parseResume(persian, { ...source, fileName: 'رزومه.md' });

  it('detects Persian and its sections', () => {
    expect(parsed.locale).toBe('fa');
    expect(parsed.sections.map((s) => s.section)).toEqual([
      'contact',
      'experience',
      'education',
      'skills',
      'languages',
    ]);
  });

  it('keeps Jalali dates as text and asks the user instead of converting', () => {
    const exp = parsed.proposals.find((p) => p.profileUpdate?.target === 'experience');
    expect(exp?.profileUpdate).toMatchObject({
      title: 'برنامه‌نویس ارشد بک‌اند',
      employerName: 'دیجی‌کالا',
      startDate: null,
      current: true,
    });
    expect(exp?.description).toMatch(/Jalali/);
    expect(parsed.warnings.join(' ')).toMatch(/Jalali/);
  });

  it('finds Persian skills and education', () => {
    const skills = parsed.proposals.filter((p) => p.kind === 'skill').map((p) => p.skillId);
    expect(skills).toEqual(expect.arrayContaining(['python', 'django', 'docker', 'postgresql']));
    const edu = parsed.proposals.find((p) => p.profileUpdate?.target === 'education');
    expect(edu?.profileUpdate).toMatchObject({
      institution: 'دانشگاه صنعتی شریف',
      degree: 'کارشناسی مهندسی کامپیوتر',
    });
  });
});

describe('helpers', () => {
  it('parses date ranges in several formats', () => {
    expect(findDateRange('2019 - 2021')).toMatchObject({ start: '2019', end: '2021' });
    expect(findDateRange('2020-05 to now')).toMatchObject({ start: '2020-05', current: true });
    expect(findDateRange('۱۳۹۸ تا ۱۴۰۰')).toMatchObject({ jalali: true, start: null, end: null });
    expect(findDateRange('no dates here')).toBeNull();
  });

  it('splits roles conservatively', () => {
    expect(splitRole('Engineer @ Snapp')).toEqual({ title: 'Engineer', employer: 'Snapp' });
    expect(splitRole('Engineer')).toEqual({ title: 'Engineer', employer: '' });
  });

  it('does not treat short words as skills in prose', () => {
    const ids = catalogMentions('I will go to the next rest stop in C').map((m) => m.skillId);
    expect(ids).toEqual([]);
    expect(catalogMentions('Wrote services in Golang').map((m) => m.skillId)).toEqual(['go']);
  });
});
