import { describe, expect, it } from 'vitest';
import {
  educationInputSchema,
  experienceInputSchema,
  localizedTextInputSchema,
  preferencesInputSchema,
  profileInputSchema,
} from './schemas.js';
import { validate } from './validate.js';

describe('schemas', () => {
  it('normalizes profile input', () => {
    const p = validate(profileInputSchema, {
      fullName: '  Sara Ahmadi ',
      phone: '+۹۸ ۹۱۲ ۱۲۳ ۴۵۶۷',
      countryCode: 'ir',
      links: [{ label: 'GitHub', url: 'https://github.com/example' }],
    });
    expect(p.fullName).toBe('Sara Ahmadi');
    expect(p.phone).toBe('+98 912 123 4567');
    expect(p.countryCode).toBe('IR');
  });

  it('rejects non-http links and bad emails', () => {
    expect(() =>
      validate(profileInputSchema, { links: [{ label: 'x', url: 'javascript:alert(1)' }] }),
    ).toThrow();
    expect(() => validate(profileInputSchema, { email: 'not-an-email' })).toThrow();
  });

  it('enforces experience date rules', () => {
    expect(() =>
      validate(experienceInputSchema, {
        employerName: 'A',
        title: 'B',
        startDate: '2022-01',
        endDate: '2021-12',
      }),
    ).toThrow(/End date is before start date/);
    expect(() =>
      validate(experienceInputSchema, {
        employerName: 'A',
        title: 'B',
        startDate: '2022',
        endDate: '2023',
        current: true,
      }),
    ).toThrow(/current position/);
    const ok = validate(experienceInputSchema, {
      employerName: 'A',
      title: 'B',
      startDate: '2022-01',
    });
    expect(ok).toMatchObject({ employmentType: 'full_time', current: false, endDate: null });
  });

  it('validates education ranges', () => {
    expect(() =>
      validate(educationInputSchema, { institution: 'U', startDate: '2015', endDate: '2014' }),
    ).toThrow();
  });

  it('dedupes preference lists and validates values', () => {
    const p = validate(preferencesInputSchema, {
      seniority: ['senior', 'mid', 'senior'],
      targetCountries: ['de', 'NL', 'DE'],
      resumeLocales: ['fa', 'en'],
      timezone: 'Asia/Tehran',
    });
    expect(p.seniority).toEqual(['senior', 'mid']);
    expect(p.targetCountries).toEqual(['DE', 'NL']);
    expect(() => validate(preferencesInputSchema, { employmentTypes: ['internship'] })).toThrow();
    expect(() => validate(preferencesInputSchema, { resumeLocales: [] })).toThrow();
    expect(() =>
      validate(preferencesInputSchema, {
        salaryFloor: { amount: 1, currency: 'euro', period: 'year' },
      }),
    ).toThrow();
  });

  it('only accepts known localized fields', () => {
    expect(() =>
      validate(localizedTextInputSchema, {
        entityType: 'profile',
        entityId: 'profile',
        field: 'bio',
        locale: 'en',
        text: 'x',
      }),
    ).toThrow(/no text field "bio"/);
    expect(() =>
      validate(localizedTextInputSchema, {
        entityType: 'profile',
        entityId: 'profile',
        field: 'summary',
        locale: 'fa',
        text: 'x',
        translationOf: ['fa'],
      }),
    ).toThrow(/translation of itself/);
  });
});
