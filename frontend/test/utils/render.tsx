import { render, type RenderOptions } from '@testing-library/react';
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
