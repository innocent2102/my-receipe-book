'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import { getSession, useSession } from 'next-auth/react';

const RevalidatingContext = createContext(false);

/** Gives up waiting for next-auth to pick up a re-confirmed session after this long. */
const REVALIDATION_TIMEOUT_MS = 10_000;

/** True while a session lost to a dropped connection is being re-checked. */
export function useSessionRevalidating(): boolean {
  return useContext(RevalidatingContext);
}

/**
 * next-auth only refetches a lost session on a cross-tab "session" message, so
 * this fakes one to make the provider pick the session up again.
 */
function reloadSessionContext() {
  window.dispatchEvent(
    new StorageEvent('storage', {
      key: 'nextauth.message',
      newValue: JSON.stringify({ event: 'session', data: { trigger: 'getSession' } }),
    })
  );
}

/**
 * A session refetch that fails while offline leaves next-auth "unauthenticated"
 * even though the sign-in cookie is still valid — and next-auth does not retry
 * on its own. When the connection returns, re-check the session and tell pages
 * to hold their login redirect until it is confirmed.
 */
export function SessionRevalidator({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const [revalidating, setRevalidating] = useState(false);

  useEffect(() => {
    if (status !== 'unauthenticated') {
      setRevalidating(false);
      return undefined;
    }
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const revalidate = async () => {
      setRevalidating(true);
      const session = await getSession({ broadcast: false }).catch(() => null);
      if (!active) return;
      if (session) {
        reloadSessionContext();
        // Normally the status flips to "authenticated" first and ends this.
        timer = setTimeout(() => setRevalidating(false), REVALIDATION_TIMEOUT_MS);
      } else {
        setRevalidating(false);
      }
    };
    window.addEventListener('online', revalidate);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('online', revalidate);
    };
  }, [status]);

  return <RevalidatingContext.Provider value={revalidating}>{children}</RevalidatingContext.Provider>;
}
