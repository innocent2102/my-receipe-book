import { act, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfflinePageCache, resetOfflinePages } from '@/lib/offlinePages';
import { applyServerRecipes, saveLocalRecipe } from '@/lib/localDb';
import { stubFetch } from '../utils/render';
import { navigation, signedIn } from '../utils/nextMocks';

type Worker = { controller: object | null } & EventTarget;

function installServiceWorker(controller: object | null): Worker {
  const worker = Object.assign(new EventTarget(), { controller }) as Worker;
  Object.defineProperty(window.navigator, 'serviceWorker', { configurable: true, value: worker });
  return worker;
}

function pagesFetched(mock: ReturnType<typeof stubFetch>) {
  return mock.mock.calls.map(([url, init]) => {
    expect((init?.headers as Record<string, string>)['X-Offline-Page']).toBe('1');
    return url;
  });
}

beforeEach(() => {
  resetOfflinePages();
});

afterEach(() => {
  Reflect.deleteProperty(window.navigator, 'serviceWorker');
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe('OfflinePageCache', () => {
  it('stores each page reached by in-app navigation once, but not the page opened first', async () => {
    installServiceWorker({});
    const fetchMock = stubFetch(() => new Response('<html></html>'));
    navigation.pathname = '/recipes';
    const { rerender } = render(<OfflinePageCache />);

    navigation.pathname = '/recipes/r1';
    rerender(<OfflinePageCache />);
    navigation.pathname = '/planner';
    rerender(<OfflinePageCache />);
    navigation.pathname = '/recipes/r1';
    rerender(<OfflinePageCache />);

    await waitFor(() => expect(pagesFetched(fetchMock)).toEqual(['/recipes/r1', '/planner']));
  });

  it('does nothing without a service worker or a connection, and retries after a failure', async () => {
    const fetchMock = stubFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    navigation.pathname = '/recipes';
    const { rerender } = render(<OfflinePageCache />);
    navigation.pathname = '/planner';
    rerender(<OfflinePageCache />);
    expect(fetchMock).not.toHaveBeenCalled();

    installServiceWorker({});
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    navigation.pathname = '/grocery';
    rerender(<OfflinePageCache />);
    expect(fetchMock).not.toHaveBeenCalled();

    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
    navigation.pathname = '/planner';
    rerender(<OfflinePageCache />);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    navigation.pathname = '/grocery';
    rerender(<OfflinePageCache />);
    navigation.pathname = '/planner';
    rerender(<OfflinePageCache />);
    await waitFor(() => expect(pagesFetched(fetchMock)).toEqual(['/planner', '/grocery', '/planner']));
  });

  it('stores the first page once the service worker takes over on a first visit', async () => {
    const worker = installServiceWorker(null);
    const fetchMock = stubFetch(() => new Response('<html></html>'));
    navigation.pathname = '/';
    render(<OfflinePageCache />);
    expect(fetchMock).not.toHaveBeenCalled();

    worker.controller = {};
    worker.dispatchEvent(new Event('controllerchange'));

    await waitFor(() => expect(pagesFetched(fetchMock)).toEqual([window.location.pathname]));
  });

  it('registers the service worker in production builds only', () => {
    const worker = Object.assign(installServiceWorker(null), {
      register: vi.fn(async () => ({})),
    });
    navigation.pathname = '/recipes';
    render(<OfflinePageCache />);
    expect(worker.register).not.toHaveBeenCalled();

    resetOfflinePages();
    vi.stubEnv('NODE_ENV', 'production');
    render(<OfflinePageCache />);
    expect(worker.register).toHaveBeenCalledWith('/sw.js', { scope: '/' });
  });

  it('unregisters a worker left over from a production build in development', async () => {
    const leftover = { unregister: vi.fn(async () => true) };
    const worker = Object.assign(installServiceWorker(null), {
      register: vi.fn(async () => ({})),
      getRegistrations: vi.fn(async () => [leftover]),
    });
    navigation.pathname = '/recipes';
    render(<OfflinePageCache />);

    await waitFor(() => expect(leftover.unregister).toHaveBeenCalledTimes(1));
    expect(worker.register).not.toHaveBeenCalled();
  });
});

describe('storing recipe pages ahead of time', () => {
  function stubCaches(stored: string[] = []) {
    const cache = {
      match: vi.fn(async (path: string) => (stored.includes(path) ? new Response('') : undefined)),
    };
    const storage = { open: vi.fn(async () => cache), delete: vi.fn(async () => true) };
    vi.stubGlobal('caches', storage);
    return storage;
  }

  it("stores every synced recipe's detail page that is not stored yet", async () => {
    installServiceWorker({});
    stubCaches(['/recipes/r2']);
    const fetchMock = stubFetch(() => new Response('<html></html>'));
    signedIn();
    await applyServerRecipes('u1', [
      { id: 'r1', title: 'Soup' },
      { id: 'r2', title: 'Cake' },
    ]);
    await saveLocalRecipe('u1', { title: 'Unsynced', ingredients: [], instructions: [] });
    navigation.pathname = '/recipes';

    render(<OfflinePageCache />);

    await waitFor(() => expect(pagesFetched(fetchMock)).toEqual(['/recipes/r1']));
  });

  it('drops pages stored by an older build and stores the current page again', async () => {
    installServiceWorker({});
    const storage = stubCaches();
    const fetchMock = stubFetch(() => new Response('<html></html>'));
    vi.stubEnv('NEXT_PUBLIC_BUILD_STAMP', 'build-2');
    localStorage.setItem('recipe-book.offlinePagesBuild', 'build-1');
    navigation.pathname = '/planner';

    render(<OfflinePageCache />);

    await waitFor(() => expect(pagesFetched(fetchMock)).toEqual(['/planner']));
    expect(storage.delete).toHaveBeenCalledWith('pages');
    expect(localStorage.getItem('recipe-book.offlinePagesBuild')).toBe('build-2');
  });

  it('keeps the pages of the current build', async () => {
    installServiceWorker({});
    const storage = stubCaches();
    const fetchMock = stubFetch(() => new Response('<html></html>'));
    vi.stubEnv('NEXT_PUBLIC_BUILD_STAMP', 'build-2');
    localStorage.setItem('recipe-book.offlinePagesBuild', 'build-2');
    navigation.pathname = '/planner';

    render(<OfflinePageCache />);
    await act(async () => {});

    expect(storage.delete).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
