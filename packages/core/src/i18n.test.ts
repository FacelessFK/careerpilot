import { describe, expect, it } from 'vitest';
import {
  directionOf,
  isLocale,
  normalizeDigits,
  normalizeText,
  otherLocales,
  toPersianDigits,
} from './i18n.js';

describe('i18n', () => {
  it('knows English is LTR and Persian is RTL', () => {
    expect(directionOf('en')).toBe('ltr');
    expect(directionOf('fa')).toBe('rtl');
    expect(otherLocales('fa')).toEqual(['en']);
  });

  it('validates locales', () => {
    expect(isLocale('fa')).toBe(true);
    expect(isLocale('de')).toBe(false);
    expect(isLocale(1)).toBe(false);
  });

  it('normalizes Persian and Arabic-Indic digits', () => {
    expect(normalizeDigits('۱۴۰۳ و ٢٠٢٤')).toBe('1403 و 2024');
    expect(toPersianDigits('2021-03')).toBe('۲۰۲۱-۰۳');
  });

  it('normalizes Arabic letter forms and whitespace but keeps ZWNJ', () => {
    expect(normalizeText('  علي   كار ')).toBe('علی کار');
    expect(normalizeText('می‌خواهم')).toBe('می‌خواهم');
  });
});
