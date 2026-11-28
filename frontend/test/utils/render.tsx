import { render, type RenderOptions } from '@testing-library/react';
import { vi } from 'vitest';
import { ThemeProvider } from '@mui/material/styles';
import type { ReactElement, ReactNode } from 'react';
import { LanguageProvider } from '@/i18n/LanguageProvider';
import { dictionaries, type Locale, type TranslationKey } from '@/i18n/translations';
import { lightTheme } from '@/theme/theme';

type Options = Omit<RenderOptions, 'wrapper'> & { locale?: Locale };

export function Providers({ children }: { children: ReactNode }) {
  return (
    <LanguageProvider>
      <ThemeProvider theme={lightTheme}>{children}</ThemeProvider>
    </LanguageProvider>
  );
}

/** Renders inside the app's language and MUI theme providers, in English by default. */
export function renderWithProviders(ui: ReactElement, { locale = 'en', ...options }: Options = {}) {
  window.localStorage.setItem('recipe-book.locale', locale);
  return render(ui, { wrapper: Providers, ...options });
}

/** English text for a key, so assertions follow the dictionary instead of hard-coded copy. */
export function tr(key: TranslationKey, values: Record<string, string | number> = {}, locale: Locale = 'en') {
  return dictionaries[locale][key].replace(/\{(\w+)\}/g, (match, token: string) =>
    token in values ? String(values[token]) : match
  );
}

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

type FetchHandler = (url: string, init: RequestInit) => Response | Promise<Response>;

/** Replaces global fetch with a router function; restore with `vi.unstubAllGlobals()`. */
export function stubFetch(handler: FetchHandler) {
  const mock = vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => handler(String(input), init));
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** Calls whose URL starts with `prefix` and use `method` (GET when the request had none). */
export function fetchCalls(mock: ReturnType<typeof stubFetch>, method: string, prefix: string) {
  return mock.mock.calls
    .filter(([input, init]) => (init?.method ?? 'GET') === method && String(input).startsWith(prefix))
    .map(([input, init]) => ({
      url: String(input),
      body: typeof init?.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    }));
}
