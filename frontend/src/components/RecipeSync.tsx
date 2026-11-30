'use client';

import { useEffect } from 'react';
import { useOnline } from '../lib/useOnline';
import { useLocalUserId } from '../lib/useLocalUser';
import { flushOutbox } from '../lib/recipeSync';
import { clearOfflineMatching } from '../lib/offlineStore';

/** Recipe caches that moved from localStorage to the on-device database. */
const LEGACY_CACHE_PREFIXES = ['recipes.', 'planned.', 'planner.'];

/** Sends recipe changes made offline to the server whenever the app is (back) online. */
export function RecipeSync() {
  const userId = useLocalUserId();
  const online = useOnline();

  useEffect(() => {
    clearOfflineMatching(LEGACY_CACHE_PREFIXES);
  }, []);

  useEffect(() => {
    if (userId && online) void flushOutbox(userId);
  }, [userId, online]);

  return null;
}
