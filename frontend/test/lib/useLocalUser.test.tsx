import { act, renderHook, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getOutbox, notifyLocalChanges, saveLocalRecipe } from '@/lib/localDb';
import {
  useLocalChanges,
  useLocalUserId,
  usePendingRecipeChanges,
  useSignInRequired,
} from '@/lib/useLocalUser';
import { SessionRevalidator } from '@/lib/sessionRevalidation';
import { RecipeSync } from '@/components/RecipeSync';
import { writeOffline, readOffline } from '@/lib/offlineStore';
import { jsonResponse, stubFetch } from '../utils/render';
import { getSession, sessionState, signedIn } from '../utils/nextMocks';

const LAST_USER_KEY = 'recipe-book.lastUserId';
const values = { title: 'Tea', ingredients: [], instructions: [] };

function setOnline(online: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useLocalUserId', () => {
  it('uses the signed-in user and remembers them for offline use', () => {
    signedIn();
    const { result } = renderHook(() => useLocalUserId());
    expect(result.current).toBe('u1');
    expect(localStorage.getItem(LAST_USER_KEY)).toBe('u1');
  });

  it('falls back to the last user only while offline and signed out', async () => {
    localStorage.setItem(LAST_USER_KEY, 'u1');
    setOnline(false);
    const offline = renderHook(() => useLocalUserId());
    await waitFor(() => expect(offline.result.current).toBe('u1'));
    offline.unmount();

    setOnline(true);
    const online = renderHook(() => useLocalUserId());
    await act(async () => {});
    expect(online.result.current).toBeNull();
  });

  it('waits for the session to resolve', () => {
    sessionState.status = 'loading';
    localStorage.setItem(LAST_USER_KEY, 'u1');
    const { result } = renderHook(() => useLocalUserId());
    expect(result.current).toBeNull();
  });
});

describe('useSignInRequired', () => {
  it('asks for sign-in only when signed out and really online', () => {
    setOnline(true);
    expect(renderHook(() => useSignInRequired()).result.current).toBe(true);

    signedIn();
    expect(renderHook(() => useSignInRequired()).result.current).toBe(false);
  });

  it('never asks for sign-in offline, not even on the first render of a page', () => {
    setOnline(false);
    const seen: boolean[] = [];
    renderHook(() => seen.push(useSignInRequired()));
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((value) => value === false)).toBe(true);
  });
});

describe('SessionRevalidator', () => {
  function renderGuarded() {
    return renderHook(() => ({ signIn: useSignInRequired(), userId: useLocalUserId() }), {
      wrapper: ({ children }) => <SessionRevalidator>{children}</SessionRevalidator>,
    });
  }

  it('holds the login redirect and reloads the session when the connection returns', async () => {
    localStorage.setItem(LAST_USER_KEY, 'u1');
    setOnline(true);
    getSession.mockResolvedValue({ user: { id: 'u1' }, expires: '2999-01-01' });
    const storageEvents: StorageEvent[] = [];
    const onStorage = (event: Event) => storageEvents.push(event as StorageEvent);
    window.addEventListener('storage', onStorage);
    const { result } = renderGuarded();

    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    expect(result.current.signIn).toBe(false);
    await waitFor(() => expect(result.current.userId).toBe('u1'));
    await waitFor(() => expect(storageEvents).toHaveLength(1));
    expect(getSession).toHaveBeenCalledWith({ broadcast: false });
    expect(JSON.parse(storageEvents[0].newValue ?? '{}')).toMatchObject({ event: 'session' });
    expect(result.current.signIn).toBe(false);
    window.removeEventListener('storage', onStorage);
  });

  it('asks for sign-in again when the server confirms the session is gone', async () => {
    setOnline(true);
    const { result } = renderGuarded();

    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current.signIn).toBe(false);

    await waitFor(() => expect(result.current.signIn).toBe(true));
  });
});

describe('useLocalChanges / usePendingRecipeChanges', () => {
  it('calls back on local changes and counts unsynced recipes', async () => {
    const onChange = vi.fn();
    renderHook(() => useLocalChanges(onChange));
    const { result } = renderHook(() => usePendingRecipeChanges('u1'));

    await saveLocalRecipe('u1', values);

    expect(onChange).toHaveBeenCalled();
    await waitFor(() => expect(result.current).toBe(1));
  });

  it('reports nothing pending without a user', async () => {
    const { result } = renderHook(() => usePendingRecipeChanges(null));
    act(() => notifyLocalChanges());
    expect(result.current).toBe(0);
  });
});

describe('RecipeSync', () => {
  it('drops the old localStorage recipe caches but keeps other offline data', () => {
    writeOffline('recipes.list', []);
    writeOffline('planner.week.2024-01-01', []);
    writeOffline('grocery.list', { items: [] });
    render(<RecipeSync />);
    expect(readOffline('recipes.list')).toBeNull();
    expect(readOffline('planner.week.2024-01-01')).toBeNull();
    expect(readOffline('grocery.list')).toEqual({ items: [] });
  });

  it('sends queued changes once the signed-in user is online', async () => {
    signedIn();
    await saveLocalRecipe('u1', values);
    const fetchMock = stubFetch(() => jsonResponse({ success: true, data: { id: 'r1', title: 'Tea' } }, 201));

    render(<RecipeSync />);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith('/api/recipes', expect.objectContaining({ method: 'POST' })));
    await waitFor(async () => expect(await getOutbox('u1')).toEqual([]));
  });

  it('does not try to sync while offline', async () => {
    signedIn();
    setOnline(false);
    await saveLocalRecipe('u1', values);
    const fetchMock = stubFetch(() => jsonResponse({}));

    render(<RecipeSync />);
    await act(async () => {});

    expect(fetchMock).not.toHaveBeenCalled();
  });
});
