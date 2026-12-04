import { z } from 'zod';
import { toPersianDigits, type Locale } from './i18n.js';

/**
 * Partial dates are stored as ISO strings with the precision the user actually knows:
 * "2021", "2021-03" or "2021-03-15". We never invent a day or month.
 */
export type PartialDate = string;

const PARTIAL_DATE = /^(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?$/;

export function parsePartialDate(
  value: string,
): { year: number; month?: number; day?: number } | undefined {
  const m = PARTIAL_DATE.exec(value);
  if (!m) return undefined;
  const year = Number(m[1]);
  if (year < 1900 || year > 2200) return undefined;
  if (m[2] === undefined) return { year };
  const month = Number(m[2]);
  if (month < 1 || month > 12) return undefined;
  if (m[3] === undefined) return { year, month };
  const day = Number(m[3]);
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > daysInMonth) return undefined;
  return { year, month, day };
}

export const partialDateSchema = z.string().refine((v) => parsePartialDate(v) !== undefined, {
  error: 'Expected a date as YYYY, YYYY-MM or YYYY-MM-DD',
});

/** Compares two partial dates by their earliest possible instant. */
export function comparePartialDates(a: PartialDate, b: PartialDate): number {
  const pa = parsePartialDate(a);
  const pb = parsePartialDate(b);
  if (!pa || !pb) throw new TypeError('Invalid partial date');
  return pa.year - pb.year || (pa.month ?? 1) - (pb.month ?? 1) || (pa.day ?? 1) - (pb.day ?? 1);
}

export type CalendarChoice = 'gregorian' | 'persian';

/**
 * Formats a partial date for display.
 *
 * Jalali (persian calendar) display is only exact for full dates. A Gregorian month or year
 * straddles two Jalali months or years, so month/year precision dates are always shown in the
 * Gregorian calendar (with Persian digits and month names for `fa`). This avoids implying a
 * precision the user never gave.
 */
export function formatPartialDate(
  value: PartialDate,
  locale: Locale,
  calendar: CalendarChoice = 'gregorian',
): string {
  const p = parsePartialDate(value);
  if (!p) throw new TypeError(`Invalid partial date "${value}"`);
  const date = new Date(Date.UTC(p.year, (p.month ?? 1) - 1, p.day ?? 1));
  const usePersian = calendar === 'persian' && p.day !== undefined;
  const tag =
    locale === 'fa'
      ? usePersian
        ? 'fa-IR-u-ca-persian-nu-arabext'
        : 'fa-IR-u-ca-gregory'
      : 'en-US';
  if (p.month === undefined) {
    return locale === 'fa' ? toPersianDigits(String(p.year)) : String(p.year);
  }
  const options: Intl.DateTimeFormatOptions = {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'long',
    ...(p.day !== undefined ? { day: 'numeric' } : {}),
  };
  return new Intl.DateTimeFormat(tag, options).format(date);
}

/** Validates an IANA time zone name using the runtime's ICU data. */
export function isValidTimeZone(zone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}
