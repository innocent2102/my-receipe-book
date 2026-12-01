'use client';

import { SessionProvider as NextAuthSessionProvider } from 'next-auth/react';
import { SessionRevalidator } from '@/lib/sessionRevalidation';

export function SessionProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextAuthSessionProvider>
      <SessionRevalidator>{children}</SessionRevalidator>
    </NextAuthSessionProvider>
  );
}

