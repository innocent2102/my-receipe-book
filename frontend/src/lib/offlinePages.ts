'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { isOnlineNow } from './useOnline';
import { useLocalUserId } from './useLocalUser';
import { getLocalRecipes, isLocalRecipeId, subscribeLocalChanges } from './localDb';

/** Header the service worker's "pages" rule (next.config.js) caches requests by. */
const OFFLINE_PAGE_HEADER = 'X-Offline-Page';
/** Must match the cacheName of that rule. */
const PAGES_CACHE = 'pages';
/** Which build the stored pages belong to (see NEXT_PUBLIC_BUILD_STAMP in next.config.js). */
const BUILD_KEY = 'recipe-book.offlinePagesBuild';
/** Stays below the rule's maxEntries so the stored recipes do not keep evicting each other. */
const MAX_RECIPE_PAGES = 400;

const cachedPaths = new Set<string>();
let started = false;
let pagesReady: Promise<void> = Promise.resolve();

/** Forgets which pages were stored this session (for tests). */
export function resetOfflinePages(): void {
  cachedPaths.clear();
  started = false;
  pagesReady = Promise.resolve();
}

function hasServiceWorker(): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller);
}

/**
 * next-pwa's `register` option only reaches the Pages Router entry (main.js),
 * so with the App Router the worker has to be registered here. The worker
 * (public/sw.js) is only generated for production builds.
 *
 * In development a worker left behind by an earlier `next start` on the same
 * origin is unregistered instead: it would serve stale cached pages and its
 * update check fails on the previous build's missing precache files.
 */
function registerServiceWorker(): void {
  if (typeof navigator === 'undefined' || !navigator.serviceWorker) return;
  if (process.env.NODE_ENV !== 'production') {
    navigator.serviceWorker
      .getRegistrations?.()
      .then((registrations) => Promise.all(registrations.map((registration) => registration.unregister())))
      .catch(() => {});
    return;
  }
  navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => {
    // Unsupported or blocked (e.g. private mode): the app just has no offline pages.
  });
}

function hasCacheStorage(): boolean {
  return typeof caches !== 'undefined';
}

const recipePagePath = (id: string) => `/recipes/${encodeURIComponent(id)}`;

/**
 * Pages stored by an earlier build point at JavaScript the new service worker
 * no longer keeps, so they would break offline. Drops them once per build.
 * Returns whether anything was dropped.
 */
async function dropPagesFromOtherBuilds(): Promise<boolean> {
  const build = process.env.NEXT_PUBLIC_BUILD_STAMP;
  if (!build || !hasCacheStorage() || !isOnlineNow()) return false;
  try {
    if (window.localStorage.getItem(BUILD_KEY) === build) return false;
    await caches.delete(PAGES_CACHE);
    window.localStorage.setItem(BUILD_KEY, build);
    return true;
  } catch {
    return false;
  }
}

/**
 * Stores a page's HTML in the service worker so a reload of it works offline.
 * In-app navigation only fetches RSC payloads, never the page itself. Each
 * page is stored once per session (later full loads refresh it anyway).
 */
async function cachePageForOffline(path: string): Promise<void> {
  if (!hasServiceWorker() || !isOnlineNow()) return;
  await pagesReady;
  if (cachedPaths.has(path) || !hasServiceWorker() || !isOnlineNow()) return;
  cachedPaths.add(path);
  try {
    const response = await fetch(path, {
      headers: { [OFFLINE_PAGE_HEADER]: '1', Accept: 'text/html' },
      credentials: 'same-origin',
    });
    // Read it to the end so the server never sees the request abandoned.
    await response.arrayBuffer();
  } catch {
    // Connection dropped: try again on the next visit.
    cachedPaths.delete(path);
  }
}

/**
 * Stores the detail page of every recipe on this device, so a recipe opened
 * offline for the first time still loads (its data comes from the device).
 * Pages already stored are skipped; one request at a time.
 */
async function cacheRecipePagesForOffline(ids: string[]): Promise<void> {
  await pagesReady;
  if (!hasServiceWorker() || !hasCacheStorage()) return;
  const cache = await caches.open(PAGES_CACHE);
  for (const id of ids.filter((recipeId) => !isLocalRecipeId(recipeId)).slice(0, MAX_RECIPE_PAGES)) {
    if (!isOnlineNow()) return;
    const path = recipePagePath(id);
    if (cachedPaths.has(path)) continue;
    if (await cache.match(path, { ignoreVary: true })) {
      cachedPaths.add(path);
      continue;
    }
    await cachePageForOffline(path);
  }
}

/** Keeps every visited page — and every recipe's page — available offline. */
export function OfflinePageCache(): null {
  const pathname = usePathname();
  const userId = useLocalUserId();

  useEffect(() => {
    if (!pathname) return undefined;
    if (started) {
      void cachePageForOffline(pathname);
      return undefined;
    }
    started = true;
    registerServiceWorker();
    if (hasServiceWorker()) {
      // The page the app was opened on came through the worker and is stored,
      // unless it was just dropped as part of an older build.
      pagesReady = dropPagesFromOtherBuilds().then((dropped) => {
        if (!dropped) cachedPaths.add(pathname);
      });
      void cachePageForOffline(pathname);
      return undefined;
    }
    // First visit: the worker only takes over after this page loaded.
    const container = typeof navigator !== 'undefined' ? navigator.serviceWorker : undefined;
    if (!container) return undefined;
    const onControllerChange = () => {
      pagesReady = dropPagesFromOtherBuilds().then(() => undefined);
      void cachePageForOffline(window.location.pathname);
    };
    container.addEventListener('controllerchange', onControllerChange, { once: true });
    return () => container.removeEventListener('controllerchange', onControllerChange);
  }, [pathname]);

  useEffect(() => {
    if (!userId) return undefined;
    let active = true;
    const storeRecipePages = () => {
      void getLocalRecipes(userId).then((recipes) => {
        if (active) void cacheRecipePagesForOffline(recipes.map((recipe) => recipe.id));
      });
    };
    storeRecipePages();
    const unsubscribe = subscribeLocalChanges(storeRecipePages);
    return () => {
      active = false;
      unsubscribe();
    };
  }, [userId]);

  return null;
}
