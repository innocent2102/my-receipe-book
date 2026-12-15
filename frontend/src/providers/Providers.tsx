'use client';

import { ThemeProvider as NextThemesProvider } from 'next-themes';
import { ThemeProvider } from '../components/ThemeProvider';
import { SessionProvider } from '../components/SessionProvider';
import { RecipeSync } from '../components/RecipeSync';
import { TimerHost } from '../components/TimerHost';
import { OfflinePageCache } from '../lib/offlinePages';
import { LanguageProvider } from '../i18n/LanguageProvider';
import EmotionRegistry from '../app/registry';

export function Providers({ children }: { children: React.ReactNode }) {
  return (
    <EmotionRegistry>
      <NextThemesProvider attribute="class" defaultTheme="system" enableSystem>
        <SessionProvider>
          <RecipeSync />
          <OfflinePageCache />
          <LanguageProvider>
            <ThemeProvider>
              {children}
              <TimerHost />
            </ThemeProvider>
          </LanguageProvider>
        </SessionProvider>
      </NextThemesProvider>
    </EmotionRegistry>
  );
}

