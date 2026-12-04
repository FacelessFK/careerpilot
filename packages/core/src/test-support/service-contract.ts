import { beforeEach, describe, expect, it } from 'vitest';
import { CareerPilotError } from '../errors.js';
import type { ProfileService } from '../profile-service.js';

/**
 * Behaviour every CareerStore implementation must support. Runs against the in-memory store in
 * packages/core and against SQLite in packages/infra, proving the core is storage-independent.
 */
export function describeProfileService(
  name: string,
  create: () => { service: ProfileService; cleanup?: () => void },
): void {
  describe(`ProfileService on ${name}`, () => {
    let service: ProfileService;
    let cleanup: (() => void) | undefined;

    beforeEach(() => {
      cleanup?.();
      const made = create();
      service = made.service;
      cleanup = made.cleanup;
      service.updateProfile({ fullName: 'Sara Ahmadi', countryCode: 'IR', defaultLocale: 'fa' });
    });

    it('creates and updates the profile, bumping its version', () => {
      const p = service.updateProfile({
        email: 'sara@example.com',
        links: [{ label: 'GitHub', url: 'https://github.com/sara' }],
      });
      expect(p).toMatchObject({
        fullName: 'Sara Ahmadi',
        email: 'sara@example.com',
        countryCode: 'IR',
        version: 2,
      });
      expect(service.getProfile()?.links).toEqual([
        { label: 'GitHub', url: 'https://github.com/sara' },
      ]);
      expect(service.updateProfile({ email: null }).email).toBeNull();
    });

    it('requires a name for a new profile', () => {
      const fresh = create();
      expect(() => fresh.service.updateProfile({ email: 'a@b.co' })).toThrow(/full name/);
      expect(() =>
        fresh.service.addExperience({ employerName: 'A', title: 'B', startDate: '2020' }),
      ).toThrow(CareerPilotError);
      fresh.cleanup?.();
    });

    it('manages experience with sorting, updates and cascading removal', () => {
      const old = service.addExperience({
        employerName: 'Old Co',
        title: 'Dev',
        startDate: '2018-01',
        endDate: '2020-06',
      });
      const cur = service.addExperience({
        employerName: 'Now Co',
        title: 'Senior Dev',
        startDate: '2020-07',
        current: true,
        employmentType: 'contract',
      });
      expect(service.listExperiences().map((e) => e.id)).toEqual([cur.id, old.id]);
      const updated = service.updateExperience(old.id, {
        title: 'Developer',
        arrangement: 'remote',
      });
      expect(updated).toMatchObject({
        title: 'Developer',
        arrangement: 'remote',
        endDate: '2020-06',
        current: false,
      });
      expect(() => service.updateExperience(old.id, { endDate: '2017-01' })).toThrow(
        /before start/,
      );
      service.setText({
        entityType: 'experience',
        entityId: old.id,
        field: 'description',
        locale: 'en',
        text: 'Built APIs',
      });
      const ach = service.addAchievement(
        { experienceId: old.id, metricValue: 40, metricUnit: '%' },
        { locale: 'en', text: 'Cut latency 40%' },
      );
      service.removeExperience(old.id);
      expect(service.listExperiences()).toHaveLength(1);
      expect(service.listAchievements().find((a) => a.id === ach.id)).toBeUndefined();
      expect(service.listTexts({ entityId: old.id })).toHaveLength(0);
      expect(service.listTexts({ entityId: ach.id })).toHaveLength(0);
    });

    it('marks current positions as having no end date', () => {
      const e = service.addExperience({
        employerName: 'A',
        title: 'B',
        startDate: '2020',
        endDate: '2021',
      });
      expect(service.updateExperience(e.id, { current: true })).toMatchObject({
        current: true,
        endDate: null,
      });
    });

    it('keeps languages and skills unique by code and canonical id', () => {
      service.setLanguage({ languageCode: 'en', proficiency: 'b2' });
      service.setLanguage({ languageCode: 'EN', proficiency: 'c1' });
      expect(service.listLanguages()).toMatchObject([{ languageCode: 'en', proficiency: 'c1' }]);
      service.setSkill({ name: 'Postgres', level: 'advanced' });
      service.setSkill({ name: 'PostgreSQL', years: 5 });
      service.setSkill({ name: 'پایتون' });
      const skills = service.listSkills();
      expect(skills.map((s) => s.skillId).sort()).toEqual(['postgresql', 'python']);
      expect(skills.find((s) => s.skillId === 'postgresql')).toMatchObject({
        years: 5,
        level: null,
        nameFa: 'پستگرس',
      });
      service.removeSkill('postgres');
      service.removeLanguage('en');
      expect(service.listSkills()).toHaveLength(1);
      expect(service.listLanguages()).toHaveLength(0);
    });

    it('tracks English/Persian translation staleness', () => {
      service.setText({
        entityType: 'profile',
        entityId: 'profile',
        field: 'summary',
        locale: 'en',
        text: 'Backend developer',
      });
      service.setText({
        entityType: 'profile',
        entityId: 'profile',
        field: 'summary',
        locale: 'fa',
        text: 'توسعه‌دهنده بک‌اند',
        translationOf: ['en'],
      });
      expect(service.listTexts().filter((t) => t.stale)).toHaveLength(0);

      service.setText({
        entityType: 'profile',
        entityId: 'profile',
        field: 'summary',
        locale: 'en',
        text: 'Senior backend developer',
      });
      const stale = service.listTexts().filter((t) => t.stale);
      expect(stale).toMatchObject([{ locale: 'fa', behind: ['en'] }]);

      service.setText({
        entityType: 'profile',
        entityId: 'profile',
        field: 'summary',
        locale: 'fa',
        text: 'توسعه‌دهنده ارشد بک‌اند',
        translationOf: ['en'],
      });
      expect(service.listTexts().filter((t) => t.stale)).toHaveLength(0);

      // Editing the Persian text without declaring it a translation makes English stale.
      service.setText({
        entityType: 'profile',
        entityId: 'profile',
        field: 'summary',
        locale: 'fa',
        text: 'توسعه‌دهنده ارشد بک‌اند و دواپس',
      });
      expect(service.listTexts().filter((t) => t.stale)).toMatchObject([
        { locale: 'en', behind: ['fa'] },
      ]);
    });

    it('treats whitespace-only and Arabic-letter differences as the same text', () => {
      service.setText({
        entityType: 'profile',
        entityId: 'profile',
        field: 'headline',
        locale: 'en',
        text: 'Dev',
      });
      service.setText({
        entityType: 'profile',
        entityId: 'profile',
        field: 'headline',
        locale: 'fa',
        text: 'برنامه نويس',
        translationOf: ['en'],
      });
      const before = service.listTexts().find((t) => t.locale === 'fa');
      service.setText({
        entityType: 'profile',
        entityId: 'profile',
        field: 'headline',
        locale: 'fa',
        text: '  برنامه نویس ',
        translationOf: ['en'],
      });
      const after = service.listTexts().find((t) => t.locale === 'fa');
      expect(after?.textHash).toBe(before?.textHash);
    });

    it('stores user text as approved and host text as draft', () => {
      const user = service.setText({
        entityType: 'profile',
        entityId: 'profile',
        field: 'headline',
        locale: 'en',
        text: 'Dev',
      });
      const host = service.setText(
        {
          entityType: 'profile',
          entityId: 'profile',
          field: 'headline',
          locale: 'fa',
          text: 'برنامه‌نویس',
        },
        'host',
      );
      expect(user.status).toBe('approved');
      expect(host).toMatchObject({ status: 'draft', origin: 'host' });
    });

    it('refuses text for missing entities or unknown translation sources', () => {
      expect(() =>
        service.setText({
          entityType: 'experience',
          entityId: 'nope',
          field: 'description',
          locale: 'en',
          text: 'x',
        }),
      ).toThrow(/No experience/);
      expect(() =>
        service.setText({
          entityType: 'profile',
          entityId: 'profile',
          field: 'summary',
          locale: 'fa',
          text: 'x',
          translationOf: ['en'],
        }),
      ).toThrow(/no en text/);
    });

    it('builds a localized view with fallback', () => {
      service.setText({
        entityType: 'profile',
        entityId: 'profile',
        field: 'headline',
        locale: 'en',
        text: 'Backend developer',
      });
      service.setSkill({ name: 'python' });
      const fa = service.view('fa');
      expect(fa.direction).toBe('rtl');
      expect(fa.profile?.headline).toMatchObject({
        text: 'Backend developer',
        locale: 'en',
        fallback: true,
      });
      expect(fa.skills[0]?.displayName).toBe('پایتون');
      const en = service.view();
      expect(en.locale).toBe('fa'); // profile default
      expect(service.view('en').skills[0]?.displayName).toBe('Python');
    });

    it('stores preferences with defaults', () => {
      expect(service.getPreferences()).toMatchObject({
        employmentTypes: ['full_time', 'contract'],
        resumeLocales: ['en'],
      });
      const p = service.updatePreferences({
        targetRoles: ['Backend Developer'],
        seniority: ['mid', 'senior'],
        markets: ['iran', 'international'],
        salaryFloor: { amount: 60000, currency: 'eur', period: 'year' },
        resumeLocales: ['en', 'fa'],
      });
      expect(p.salaryFloor).toEqual({ amount: 60000, currency: 'EUR', period: 'year' });
      expect(service.getPreferences()).toMatchObject({
        targetRoles: ['Backend Developer'],
        markets: ['iran', 'international'],
      });
      expect(service.updatePreferences({ salaryFloor: null }).salaryFloor).toBeNull();
    });

    it('stores minimal work eligibility only', () => {
      expect(service.getEligibility().needsSponsorship).toBeNull();
      const e = service.updateEligibility({
        workFromCountry: 'ir',
        needsSponsorship: true,
        relocationWilling: true,
        relocationCountries: ['de', 'nl'],
      });
      expect(e).toMatchObject({
        workFromCountry: 'IR',
        needsSponsorship: true,
        relocationCountries: ['DE', 'NL'],
      });
      expect(service.updateEligibility({ relocationWilling: false }).relocationCountries).toEqual(
        [],
      );
      expect(() => service.updateEligibility({ passportNumber: 'X1' })).toThrow(
        /never stores passport/,
      );
    });

    it('registers project folders without duplicates', () => {
      const p = service.registerProjectFolder(
        { name: 'api', path: '/home/s/api' },
        { path: '/home/s/api', realPath: '/home/s/api' },
      );
      expect(p.lastScannedAt).toBeNull();
      expect(() =>
        service.registerProjectFolder(
          { name: 'other', path: '/x' },
          { path: '/x', realPath: '/home/s/api' },
        ),
      ).toThrow(/already registered/);
      expect(() =>
        service.registerProjectFolder({ name: 'API', path: '/y' }, { path: '/y', realPath: '/y' }),
      ).toThrow(/already registered/);
      expect(service.unregisterProjectFolder('api').id).toBe(p.id);
      expect(service.listProjectFolders()).toHaveLength(0);
    });
  });
}
