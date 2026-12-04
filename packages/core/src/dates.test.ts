import { describe, expect, it } from 'vitest';
import {
  comparePartialDates,
  formatPartialDate,
  isValidTimeZone,
  parsePartialDate,
  partialDateSchema,
} from './dates.js';

describe('partial dates', () => {
  it('parses year, month and day precision without inventing values', () => {
    expect(parsePartialDate('2021')).toEqual({ year: 2021 });
    expect(parsePartialDate('2021-03')).toEqual({ year: 2021, month: 3 });
    expect(parsePartialDate('2024-02-29')).toEqual({ year: 2024, month: 2, day: 29 });
  });

  it('rejects impossible dates', () => {
    for (const bad of ['2023-02-29', '2021-13', '21-03', '2021/03', '1800', '2021-00']) {
      expect(parsePartialDate(bad), bad).toBeUndefined();
    }
    expect(partialDateSchema.safeParse('2021-3').success).toBe(false);
  });

  it('compares by earliest instant', () => {
    expect(comparePartialDates('2021', '2021-01-01')).toBe(0);
    expect(comparePartialDates('2020-12', '2021')).toBeLessThan(0);
    expect(comparePartialDates('2022-05-02', '2022-05-01')).toBeGreaterThan(0);
  });

  it('formats in English and Persian', () => {
    expect(formatPartialDate('2021-03', 'en')).toBe('March 2021');
    expect(formatPartialDate('2021', 'fa')).toBe('۲۰۲۱');
    expect(formatPartialDate('2021-03', 'fa')).toContain('۲۰۲۱');
  });

  it('uses the Jalali calendar only for full dates', () => {
    // 21 March 2021 is 1 Farvardin 1400.
    expect(formatPartialDate('2021-03-21', 'fa', 'persian')).toContain('۱۴۰۰');
    // Month precision stays Gregorian, because a Gregorian month spans two Jalali months.
    expect(formatPartialDate('2021-03', 'fa', 'persian')).toContain('۲۰۲۱');
  });

  it('validates IANA time zones', () => {
    expect(isValidTimeZone('Asia/Tehran')).toBe(true);
    expect(isValidTimeZone('Mars/Base')).toBe(false);
  });
});
