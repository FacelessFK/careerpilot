import { CareerPilotError, isLocale, type Locale } from '@careerpilot/core';

export function csv(value: string): string[] {
  return value
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

export function triState(value: string): boolean | null {
  const v = value.trim().toLowerCase();
  if (['yes', 'y', 'true'].includes(v)) return true;
  if (['no', 'n', 'false'].includes(v)) return false;
  if (['unknown', 'unset', 'null', ''].includes(v)) return null;
  throw new CareerPilotError('VALIDATION', `Expected yes, no or unknown (got "${value}")`);
}

export function localeOption(value: string | undefined, fallback: Locale = 'en'): Locale {
  if (value === undefined) return fallback;
  if (!isLocale(value))
    throw new CareerPilotError('VALIDATION', `Locale must be "en" or "fa" (got "${value}")`);
  return value;
}

export function numberOption(value: string, name: string): number {
  const n = Number(value);
  if (!Number.isFinite(n))
    throw new CareerPilotError('VALIDATION', `${name} must be a number (got "${value}")`);
  return n;
}

/** Removes undefined values so partial updates only touch the fields the user passed. */
export function defined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  return Object.fromEntries(Object.entries(obj).filter(([, v]) => v !== undefined)) as Partial<T>;
}
