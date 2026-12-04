/**
 * Guard against identity and immigration documents. CareerPilot stores only the minimal
 * work-eligibility facts it needs and must never hold passport, national ID, visa or permit
 * numbers. Strict schemas already reject unknown keys; this module gives a clear error when a
 * caller tries to send one of these fields, and spots values that look like document numbers.
 */
const FORBIDDEN_KEY_PATTERNS: readonly RegExp[] = [
  /passport/i,
  /national[_\s-]?(id|code|number)/i,
  /\bnid\b/i,
  /melli/i, // Iranian national code (kod-e melli)
  /\bssn\b|social[_\s-]?security/i,
  /visa[_\s-]?(number|no|id)/i,
  /permit[_\s-]?(number|no|id)/i,
  /residence[_\s-]?(card|permit)/i,
  /green[_\s-]?card/i,
  /immigration[_\s-]?(document|file|number)/i,
  /citizenship/i,
  /date[_\s-]?of[_\s-]?birth|birth[_\s-]?date|\bdob\b/i,
  /id[_\s-]?card/i,
  /driver'?s?[_\s-]?licen[cs]e/i,
];

export function isForbiddenFieldName(key: string): boolean {
  return FORBIDDEN_KEY_PATTERNS.some((re) => re.test(key));
}

/** Walks a plain object and returns the paths of keys that name identity or immigration data. */
export function findForbiddenFields(value: unknown, path = ''): string[] {
  if (value === null || typeof value !== 'object') return [];
  const found: string[] = [];
  const entries = Array.isArray(value)
    ? value.map((v, i) => [String(i), v] as const)
    : Object.entries(value as Record<string, unknown>);
  for (const [key, child] of entries) {
    const childPath = path ? `${path}.${key}` : key;
    if (!Array.isArray(value) && isForbiddenFieldName(key)) found.push(childPath);
    found.push(...findForbiddenFields(child, childPath));
  }
  return found;
}

const DOCUMENT_HINT =
  /(passport|پاسپورت|گذرنامه|national\s*(id|code)|کد\s*ملی|شماره\s*ملی|visa\s*(no|number)|شماره\s*ویزا)/i;

/**
 * Returns true when free text appears to contain an identity document number, for example
 * "passport: X1234567" or "کد ملی ۰۰۱۲۳۴۵۶۷۸". Used to reject such text in profile fields.
 */
export function looksLikeIdentityDocument(text: string): boolean {
  const normalized = text.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
  if (!DOCUMENT_HINT.test(normalized)) return false;
  const joined = normalized.replace(/(\d)[\s-]+(?=\d)/g, '$1');
  return /(?:^|[^A-Z0-9])[A-Z]{0,2}\d{6,12}(?:$|[^0-9])/i.test(joined);
}
