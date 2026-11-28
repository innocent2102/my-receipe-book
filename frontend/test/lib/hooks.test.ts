import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOnline } from '@/lib/useOnline';
import { useNameCatalog } from '@/lib/useNameCatalog';

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

function setOnLine(value: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { value, configurable: true });
}

afterEach(() => {
  setOnLine(true);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('useOnline', () => {
  it('reflects navigator.onLine and follows online/offline events', () => {
    setOnLine(false);
    const { result, unmount } = renderHook(() => useOnline());
    expect(result.current).toBe(false);

    setOnLine(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    expect(result.current).toBe(true);

    setOnLine(false);
    act(() => {
      window.dispatchEvent(new Event('offline'));
    });
    expect(result.current).toBe(false);

    const remove = vi.spyOn(window, 'removeEventListener');
    unmount();
    expect(remove).toHaveBeenCalledWith('online', expect.any(Function));
    expect(remove).toHaveBeenCalledWith('offline', expect.any(Function));
  });
});

describe('useNameCatalog', () => {
  it('loads the catalog on mount', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: ['Salt'] }));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useNameCatalog('/api/ingredients', 'ingredient'));
    await waitFor(() => expect(result.current.options).toEqual(['Salt']));
    expect(fetchMock).toHaveBeenCalledWith('/api/ingredients', { cache: 'no-store' });
  });

  it('keeps an empty list when loading fails', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const { result } = renderHook(() => useNameCatalog('/api/tags', 'tag'));
    await waitFor(() => expect(error).toHaveBeenCalled());
    expect(result.current.options).toEqual([]);
  });

  it('ignores unsuccessful responses', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: false }, 500));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useNameCatalog('/api/tags', 'tag'));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(result.current.options).toEqual([]);
  });

  it('remember adds a normalised name optimistically and applies the server list', async () => {
    let resolvePost: (res: Response) => void = () => {};
    const fetchMock = vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return new Promise<Response>((resolve) => {
          resolvePost = resolve;
        });
      }
      return Promise.resolve(jsonResponse({ success: true, data: ['Salt'] }));
    });
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useNameCatalog('/api/ingredients', 'ingredient'));
    await waitFor(() => expect(result.current.options).toEqual(['Salt']));

    let pending: Promise<void> = Promise.resolve();
    act(() => {
      pending = result.current.remember('  Black   pepper ');
    });
    expect(result.current.options).toEqual(['Black pepper', 'Salt']);
    expect(JSON.parse(fetchMock.mock.calls[1][1]!.body as string)).toEqual({ name: 'Black pepper' });

    await act(async () => {
      resolvePost(jsonResponse({ success: true, data: ['Black pepper', 'Pepper', 'Salt'] }));
      await pending;
    });
    expect(result.current.options).toEqual(['Black pepper', 'Pepper', 'Salt']);
  });

  it('remember skips blanks and case-insensitive duplicates', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: ['Salt'] }));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useNameCatalog('/api/ingredients', 'ingredient'));
    await waitFor(() => expect(result.current.options).toEqual(['Salt']));
    await act(async () => {
      await result.current.remember('   ');
      await result.current.remember('SALT');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('forget removes the option and sends a DELETE', async () => {
    const fetchMock = vi.fn((_url: string, init?: RequestInit) =>
      Promise.resolve(
        init?.method === 'DELETE'
          ? jsonResponse({ success: true, data: ['Salt'] })
          : jsonResponse({ success: true, data: ['Salt', 'Sugar & spice'] })
      )
    );
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useNameCatalog('/api/ingredients', 'ingredient'));
    await waitFor(() => expect(result.current.options).toHaveLength(2));
    await act(async () => {
      await result.current.forget('Sugar & spice');
    });
    expect(result.current.options).toEqual(['Salt']);
    expect(fetchMock).toHaveBeenLastCalledWith('/api/ingredients?name=Sugar%20%26%20spice', {
      method: 'DELETE',
    });
  });

  it('logs failures of remember and forget without throwing', async () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ success: true, data: ['Salt'] }))
      .mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useNameCatalog('/api/tags', 'tag'));
    await waitFor(() => expect(result.current.options).toEqual(['Salt']));
    await act(async () => {
      await result.current.remember('Quick');
    });
    await act(async () => {
      await result.current.forget('Salt');
    });
    expect(error).toHaveBeenCalledTimes(2);
    expect(result.current.options).toEqual(['Quick']);
  });
});
