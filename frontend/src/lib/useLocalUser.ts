'use client';

import { useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { isOnlineNow, useOnline } from './useOnline';
import { countPending, subscribeLocalChanges } from './localDb';
import { useSessionRevalidating } from './sessionRevalidation';

const LAST_USER_KEY = 'recipe-book.lastUserId';

function readLastUserId(): string | null {
  try {
    return window.localStorage.getItem(LAST_USER_KEY);
  } catch {
    return null;
  }
}

/**
 * The user whose on-device database pages should use. That is the signed-in
 * user, or — when the session cannot be confirmed because there is no
 * connection — the last user who signed in on this device.
 */
export function useLocalUserId(): string | null {
  const { data, status } = useSession();
  const online = useOnline();
  const revalidating = useSessionRevalidating();
  const sessionUserId =
    status === 'authenticated' ? (data?.user?.id ?? data?.user?.email ?? null) : null;
  const [lastUserId, setLastUserId] = useState<string | null>(null);

  useEffect(() => {
    if (sessionUserId) {
      try {
        window.localStorage.setItem(LAST_USER_KEY, sessionUserId);
      } catch {
        // Storage disabled: offline fallback just won't know the user.
      }
    } else {
      setLastUserId(readLastUserId());
    }
  }, [sessionUserId]);

  if (sessionUserId) return sessionUserId;
  if (status === 'unauthenticated' && (!online || revalidating)) return lastUserId;
  return null;
}

/**
 * Whether a page should send the user to the login page. Only when the
 * session is really gone: never while offline (the device's data is used
 * instead) and not while a session lost to a dropped connection is re-checked.
 */
export function useSignInRequired(): boolean {
  const { status } = useSession();
  const online = useOnline();
  const revalidating = useSessionRevalidating();
  // `online` starts optimistic on a freshly mounted page, so ask the browser too.
  return status === 'unauthenticated' && online && isOnlineNow() && !revalidating;
}

/** Calls `onChange` whenever the on-device database changes (e.g. after a sync). */
export function useLocalChanges(onChange: () => void): void {
  const latest = useRef(onChange);
  latest.current = onChange;

  useEffect(() => subscribeLocalChanges(() => latest.current()), []);
}

/** Number of recipe changes on this device still waiting to reach the server. */
export function usePendingRecipeChanges(userId: string | null): number {
  const [pending, setPending] = useState(0);

  useEffect(() => {
    if (!userId) {
      setPending(0);
      return undefined;
    }
    let active = true;
    const update = () => {
      void countPending(userId).then((count) => {
        if (active) setPending(count);
      });
    };
    update();
    const unsubscribe = subscribeLocalChanges(update);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId]);

  return pending;
}
