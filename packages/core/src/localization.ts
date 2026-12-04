import type { Locale } from './i18n.js';
import type { LocalizedText } from './model.js';

export interface TranslationState {
  locale: Locale;
  /** True when another locale's text changed after this text was written. */
  stale: boolean;
  /** Locales whose current text this one has not caught up with. */
  behind: Locale[];
}

/**
 * Computes translation staleness for the texts of one (entity, field).
 *
 * Every write gets a higher `revision` than the other texts in its group. A write can declare
 * that it is a translation of other locales; it then records their current hashes in
 * `basisHashes`. Text X is behind locale Y when Y was written after X, unless Y was declared a
 * translation of X's current text. So editing the English summary marks the Persian one as out
 * of date, and saving a fresh Persian translation of it brings both back in sync.
 */
export function translationStates(texts: readonly LocalizedText[]): TranslationState[] {
  return texts.map((x) => {
    const behind: Locale[] = [];
    for (const y of texts) {
      if (y.locale === x.locale) continue;
      const yIsNewer = y.revision > x.revision;
      const yTranslatesX = y.basisHashes[x.locale] === x.textHash;
      if (yIsNewer && !yTranslatesX) behind.push(y.locale);
    }
    return { locale: x.locale, stale: behind.length > 0, behind };
  });
}

/** Groups texts by entity and field so staleness can be computed per group. */
export function groupTexts(texts: readonly LocalizedText[]): Map<string, LocalizedText[]> {
  const groups = new Map<string, LocalizedText[]>();
  for (const t of texts) {
    const key = `${t.entityType}:${t.entityId}:${t.field}`;
    const list = groups.get(key) ?? [];
    list.push(t);
    groups.set(key, list);
  }
  return groups;
}

export interface TextWithState extends LocalizedText {
  stale: boolean;
  behind: Locale[];
}

export function withTranslationStates(texts: readonly LocalizedText[]): TextWithState[] {
  const states = new Map<string, TranslationState>();
  for (const group of groupTexts(texts).values()) {
    const computed = translationStates(group);
    group.forEach((t, i) => {
      const state = computed[i];
      if (state) states.set(t.id, state);
    });
  }
  return texts.map((t) => {
    const state = states.get(t.id);
    return { ...t, stale: state?.stale ?? false, behind: state?.behind ?? [] };
  });
}
