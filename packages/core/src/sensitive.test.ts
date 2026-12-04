import { describe, expect, it } from 'vitest';
import { CareerPilotError } from './errors.js';
import { eligibilityInputSchema, profileInputSchema } from './schemas.js';
import {
  findForbiddenFields,
  isForbiddenFieldName,
  looksLikeIdentityDocument,
} from './sensitive.js';
import { validate } from './validate.js';

describe('identity and immigration data guard', () => {
  it('recognises forbidden field names', () => {
    for (const key of [
      'passportNumber',
      'passport_no',
      'nationalId',
      'national_code',
      'kodMelli',
      'visaNumber',
      'permit_id',
      'ssn',
      'citizenship',
      'dateOfBirth',
      'greenCard',
    ]) {
      expect(isForbiddenFieldName(key), key).toBe(true);
    }
    for (const key of ['workFromCountry', 'needsSponsorship', 'relocationCountries', 'fullName']) {
      expect(isForbiddenFieldName(key), key).toBe(false);
    }
  });

  it('finds nested forbidden fields', () => {
    expect(findForbiddenFields({ a: { passport: 'x' }, list: [{ nationalId: 1 }] })).toEqual([
      'a.passport',
      'list.0.nationalId',
    ]);
  });

  it('rejects eligibility input carrying document fields with a clear error', () => {
    try {
      validate(eligibilityInputSchema, { workFromCountry: 'IR', passportNumber: 'X1234567' });
      expect.fail('should throw');
    } catch (error) {
      expect(error).toBeInstanceOf(CareerPilotError);
      expect((error as CareerPilotError).code).toBe('SENSITIVE_DATA');
    }
  });

  it('rejects unknown eligibility keys even when they look harmless', () => {
    expect(() =>
      validate(eligibilityInputSchema, { workFromCountry: 'IR', nationality: 'IR' }),
    ).toThrow(/Invalid input/);
  });

  it('spots document numbers in free text', () => {
    expect(looksLikeIdentityDocument('Passport: K12345678')).toBe(true);
    expect(looksLikeIdentityDocument('کد ملی ۰۰۱۲۳۴۵۶۷۸')).toBe(true);
    expect(looksLikeIdentityDocument('Passionate about passports of data, 10 years')).toBe(false);
    expect(looksLikeIdentityDocument('Reduced latency by 40% for 1200000 users')).toBe(false);
    expect(() => validate(profileInputSchema, { fullName: 'Ali, passport X1234567' })).toThrow();
  });
});
