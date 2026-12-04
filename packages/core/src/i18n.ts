/**
 * Locale handling. CareerPilot stores language-neutral facts once and descriptive text per locale.
 * English is left-to-right; Persian is right-to-left.
 */
export const LOCALES = ['en', 'fa'] as const;
export type Locale = (typeof LOCALES)[number];
export type TextDirection = 'ltr' | 'rtl';

export function isLocale(value: unknown): value is Locale {
  return typeof value === 'string' && (LOCALES as readonly string[]).includes(value);
}

export function directionOf(locale: Locale): TextDirection {
  return locale === 'fa' ? 'rtl' : 'ltr';
}

export function otherLocales(locale: Locale): Locale[] {
  return LOCALES.filter((l) => l !== locale);
}

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_INDIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Converts Persian (U+06F0..) and Arabic-Indic (U+0660..) digits to ASCII digits. */
export function normalizeDigits(text: string): string {
  let out = '';
  for (const ch of text) {
    const p = PERSIAN_DIGITS.indexOf(ch);
    if (p >= 0) {
      out += String(p);
      continue;
    }
    const a = ARABIC_INDIC_DIGITS.indexOf(ch);
    out += a >= 0 ? String(a) : ch;
  }
  return out;
}

/** Converts ASCII digits to Persian digits. */
export function toPersianDigits(text: string): string {
  return text.replace(/[0-9]/g, (d) => PERSIAN_DIGITS[Number(d)] ?? d);
}

/**
 * Normalizes text for comparison and hashing: Unicode NFC, Arabic Yeh/Kaf to Persian forms,
 * ASCII digits, collapsed whitespace. Zero-width non-joiners are kept because they are
 * meaningful in Persian orthography.
 */
export function normalizeText(text: string): string {
  return normalizeDigits(text.normalize('NFC'))
    .replace(/ي/g, 'ی') // Arabic Yeh -> Persian Yeh
    .replace(/ك/g, 'ک') // Arabic Kaf -> Persian Keheh
    .replace(/\s+/g, ' ')
    .trim();
}
