import { describe, expect, it } from 'vitest';
import { COUNTRY_CODES, countryName, normalizeCountryCode } from './countries.js';
import { findCatalogSkill, resolveSkill, SKILL_CATALOG } from './skills.js';

describe('countries', () => {
  it('has all 249 ISO 3166-1 alpha-2 codes', () => {
    expect(COUNTRY_CODES.size).toBe(249);
  });

  it('normalizes codes and rejects unknown ones', () => {
    expect(normalizeCountryCode(' ir ')).toBe('IR');
    expect(normalizeCountryCode('UK')).toBeUndefined();
    expect(normalizeCountryCode('EMEA')).toBeUndefined();
  });

  it('names countries in English and Persian', () => {
    expect(countryName('DE', 'en')).toBe('Germany');
    expect(countryName('IR', 'fa')).toBe('ایران');
  });
});

describe('skill catalog', () => {
  it('has unique ids and Persian names for every skill', () => {
    const ids = SKILL_CATALOG.map((s) => s.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of SKILL_CATALOG) expect(s.fa.length, s.id).toBeGreaterThan(0);
  });

  it('resolves aliases and Persian names to canonical ids', () => {
    expect(findCatalogSkill('Postgres')?.id).toBe('postgresql');
    expect(findCatalogSkill('پایتون')?.id).toBe('python');
    expect(findCatalogSkill('node.js')?.id).toBe('nodejs');
    expect(findCatalogSkill('K8S')?.id).toBe('kubernetes');
  });

  it('keeps unknown skills as custom skills', () => {
    expect(resolveSkill('Temporal.io')).toEqual({
      skillId: 'custom:temporal.io',
      nameEn: 'Temporal.io',
      nameFa: null,
      inCatalog: false,
    });
    expect(resolveSkill('طراحی پایگاه داده').nameFa).toBe('طراحی پایگاه داده');
    expect(() => resolveSkill('   ')).toThrow();
  });
});
