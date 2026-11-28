import { describe, expect, it } from 'vitest';
import { DEFAULT_LOCALE, dictionaries, isLocale, locales } from '@/i18n/translations';

const placeholders = (text: string) => [...text.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

describe('translations', () => {
  const enKeys = Object.keys(dictionaries.en).sort();

  it.each(locales)('%s has exactly the same keys as en', (locale) => {
    expect(Object.keys(dictionaries[locale]).sort()).toEqual(enKeys);
  });

  it.each(locales)('%s has no empty strings', (locale) => {
    const empty = Object.entries(dictionaries[locale])
      .filter(([, value]) => typeof value !== 'string' || value.trim() === '')
      .map(([key]) => key);
    expect(empty).toEqual([]);
  });

  it('uses the same placeholders in every locale', () => {
    const mismatched = enKeys.filter((key) => {
      const expected = placeholders(dictionaries.en[key as keyof typeof dictionaries.en]);
      return locales.some(
        (locale) =>
          JSON.stringify(placeholders(dictionaries[locale][key as keyof typeof dictionaries.en])) !==
          JSON.stringify(expected)
      );
    });
    expect(mismatched).toEqual([]);
  });

  it('defines every plural category Polish needs for each plural key', () => {
    const bases = enKeys.filter((key) => key.endsWith('.one')).map((key) => key.slice(0, -4));
    expect(bases.length).toBeGreaterThan(0);
    for (const base of bases) {
      for (const category of ['one', 'few', 'many', 'other']) {
        expect(enKeys).toContain(`${base}.${category}`);
      }
    }
  });

  it('isLocale only accepts supported locales', () => {
    expect(isLocale('pl')).toBe(true);
    expect(isLocale('en')).toBe(true);
    expect(isLocale('de')).toBe(false);
    expect(isLocale(null)).toBe(false);
    expect(isLocale(DEFAULT_LOCALE)).toBe(true);
  });
});
