import { act, renderHook, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getOutbox, notifyLocalChanges, saveLocalRecipe } from '@/lib/localDb';
import { useLocalChanges, useLocalUserId, usePendingRecipeChanges } from '@/lib/useLocalUser';
import { RecipeSync } from '@/components/RecipeSync';
import { writeOffline, readOffline } from '@/lib/offlineStore';
import { jsonResponse, stubFetch } from '../utils/render';
import { sessionState, signedIn } from '../utils/nextMocks';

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
