import { act, renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider, useTranslation } from '@/i18n/LanguageProvider';
import type { TranslationKey } from '@/i18n/translations';

const wrapper = ({ children }: { children: ReactNode }) => (
  <LanguageProvider>{children}</LanguageProvider>
);

function setLanguages(languages: string[]) {
  Object.defineProperty(navigator, 'languages', { value: languages, configurable: true });
}

beforeEach(() => {
  setLanguages(['de-DE']);
});

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

async function renderTranslation() {
  const hook = renderHook(() => useTranslation(), { wrapper });
  await waitFor(() => expect(document.documentElement.lang).toBe(hook.result.current.locale));
  return hook;
}

describe('LanguageProvider', () => {
  it('throws when used outside the provider', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useTranslation())).toThrow(/within a LanguageProvider/);
  });

  it('falls back to Polish when nothing is stored or detected', async () => {
    const { result } = await renderTranslation();
    expect(result.current.locale).toBe('pl');
    expect(result.current.t('common.cancel')).toBe('Anuluj');
  });

  it('detects the browser language', async () => {
    setLanguages(['fr-FR', 'en-GB']);
    const { result } = renderHook(() => useTranslation(), { wrapper });
    await waitFor(() => expect(result.current.locale).toBe('en'));
    expect(document.documentElement.lang).toBe('en');
  });

  it('prefers a stored locale over the browser language', async () => {
    setLanguages(['en-US']);
    localStorage.setItem('recipe-book.locale', 'pl');
    const { result } = renderHook(() => useTranslation(), { wrapper });
    await waitFor(() => expect(document.documentElement.lang).toBe('pl'));
    expect(result.current.locale).toBe('pl');
    expect(result.current.localeReady).toBe(true);
  });

  it('switches language and persists the choice', async () => {
    const { result } = await renderTranslation();
    act(() => result.current.setLocale('en'));
    expect(result.current.locale).toBe('en');
    expect(result.current.t('common.cancel')).toBe('Cancel');
    expect(localStorage.getItem('recipe-book.locale')).toBe('en');
    await waitFor(() => expect(document.documentElement.lang).toBe('en'));
  });

  it('keeps working when storage is unavailable', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('denied');
    });
    const { result } = await renderTranslation();
    act(() => result.current.setLocale('en'));
    expect(result.current.locale).toBe('en');
  });

  it('interpolates known placeholders and leaves unknown ones', async () => {
    const { result } = await renderTranslation();
    act(() => result.current.setLocale('en'));
    expect(result.current.t('recipes.search.noResults.body', { query: 'soup' })).toBe(
      'No recipes match “soup”. Try a different search term.'
    );
    expect(result.current.t('recipes.search.noResults.body', { other: 1 })).toContain('{query}');
    expect(result.current.t('recipes.search.noResults.body')).toContain('{query}');
  });

  it('returns the key for unknown translations', async () => {
    const { result } = await renderTranslation();
    expect(result.current.t('missing.key' as TranslationKey)).toBe('missing.key');
  });

  it.each([
    [1, 'Znaleziono 1 przepis'],
    [3, 'Znaleziono 3 przepisy'],
    [22, 'Znaleziono 22 przepisy'],
    [5, 'Znaleziono 5 przepisów'],
    [12, 'Znaleziono 12 przepisów'],
    [0, 'Znaleziono 0 przepisów'],
    [1.5, 'Znaleziono 1.5 przepisu'],
  ])('tPlural picks the Polish form for %s', async (count, expected) => {
    const { result } = await renderTranslation();
    expect(result.current.tPlural('recipes.search.results', count)).toBe(expected);
  });

  it('tPlural uses English one/other forms and extra values', async () => {
    const { result } = await renderTranslation();
    act(() => result.current.setLocale('en'));
    expect(result.current.tPlural('recipes.search.results', 1)).toBe('1 recipe found');
    expect(result.current.tPlural('recipes.search.results', 4)).toBe('4 recipes found');
  });
});
