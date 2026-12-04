import type { z } from 'zod';
import { CareerPilotError } from './errors.js';
import { findForbiddenFields } from './sensitive.js';

/**
 * Parses untrusted input with a schema. Identity and immigration fields are rejected with a
 * dedicated error before schema validation, so the user sees why instead of "unknown key".
 */
export function validate<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const forbidden = findForbiddenFields(input);
  if (forbidden.length > 0) {
    throw new CareerPilotError(
      'SENSITIVE_DATA',
      'CareerPilot never stores passport, national ID, visa, permit or other identity document data.',
      forbidden.map((f) => `Rejected field: ${f}`),
    );
  }
  const result = schema.safeParse(input);
  if (!result.success) {
    const issues = result.error.issues.map(
      (i) => `${i.path.length ? i.path.join('.') + ': ' : ''}${i.message}`,
    );
    throw new CareerPilotError('VALIDATION', `Invalid input: ${issues.join('; ')}`, issues);
  }
  return result.data;
}
