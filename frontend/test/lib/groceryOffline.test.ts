import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyOp,
  fetchList,
  flushQueue,
  isLocalId,
  mergeKey,
  newLocalId,
  queueAdditions,
  readCachedItems,
  readQueue,
  replayQueue,
  writeCachedItems,
  writeQueue,
  type GroceryItem,
  type PendingOp,
} from '@/lib/groceryOffline';

const item = (overrides: Partial<GroceryItem>): GroceryItem => ({
  id: 'i',
  name: 'Item',
  amount: 1,
  unit: '',
  checked: false,
  ...overrides,
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

afterEach(() => {
  localStorage.clear();
  vi.unstubAllGlobals();
});

describe('ids and merge keys', () => {
  it('creates unique local ids', () => {
    const a = newLocalId();
    const b = newLocalId();
    expect(a).not.toBe(b);
    expect(isLocalId(a)).toBe(true);
    expect(isLocalId('srv-1')).toBe(false);
  });

  it('normalises whitespace and case in the merge key', () => {
    expect(mergeKey('  Red   Onion ', ' G ')).toBe('red onion|g');
    expect(mergeKey('Red onion', 'g')).toBe(mergeKey('RED ONION', 'G'));
  });
});

describe('applyOp', () => {
  const base = [
    item({ id: 'a', name: 'Milk', amount: 1, unit: 'l' }),
    item({ id: 'b', name: 'Bread', checked: true }),
  ];

  it('merges an add into an existing line with the same name and unit and unchecks it', () => {
    const result = applyOp(base, { kind: 'add', localId: 'local-1', name: 'bread', amount: 2, unit: '' });
    expect(result).toHaveLength(2);
    expect(result.find((i) => i.id === 'b')).toMatchObject({ amount: 3, checked: false });
  });

  it('appends new items and keeps unchecked items sorted first by name', () => {
    const result = applyOp(base, { kind: 'add', localId: 'local-1', name: 'Apples', amount: 3, unit: 'pcs' });
    expect(result.map((i) => i.id)).toEqual(['local-1', 'a', 'b']);
    expect(result[0]).toEqual({ id: 'local-1', name: 'Apples', amount: 3, unit: 'pcs', checked: false });
  });

  it('does not merge the same name in a different unit', () => {
    const result = applyOp(base, { kind: 'add', localId: 'local-2', name: 'Milk', amount: 1, unit: 'ml' });
    expect(result).toHaveLength(3);
  });

  it('toggles, removes and clears checked items', () => {
    const toggled = applyOp(base, { kind: 'toggle', itemId: 'a', checked: true });
    expect(toggled.find((i) => i.id === 'a')?.checked).toBe(true);
    expect(applyOp(base, { kind: 'remove', itemId: 'a' }).map((i) => i.id)).toEqual(['b']);
    expect(applyOp(base, { kind: 'clearChecked' }).map((i) => i.id)).toEqual(['a']);
  });

  it('ignores unknown operations', () => {
    expect(applyOp(base, { kind: 'nope' } as unknown as PendingOp)).toBe(base);
  });
});

describe('cache helpers', () => {
  it('default to empty lists and persist values', () => {
    expect(readCachedItems()).toEqual([]);
    expect(readQueue()).toEqual([]);
    writeCachedItems([item({ id: 'x' })]);
    writeQueue([{ kind: 'clearChecked' }]);
    expect(readCachedItems()).toHaveLength(1);
    expect(readQueue()).toEqual([{ kind: 'clearChecked' }]);
  });

  it('queueAdditions applies additions locally and queues them', () => {
    writeCachedItems([item({ id: 'a', name: 'Milk', unit: 'l', amount: 1 })]);
    const count = queueAdditions([
      { name: 'milk', amount: 2, unit: 'l', recipeId: 'r1' },
      { name: 'Eggs', amount: 6, unit: '' },
    ]);
    expect(count).toBe(2);
    const items = readCachedItems();
    expect(items.find((i) => i.id === 'a')?.amount).toBe(3);
    expect(items.find((i) => i.name === 'Eggs')?.id).toMatch(/^local-/);
    const queue = readQueue();
    expect(queue).toHaveLength(2);
    expect(queue[0]).toMatchObject({ kind: 'add', name: 'milk', recipeId: 'r1' });
  });
});

describe('fetchList', () => {
  it('returns the items of the list', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ success: true, data: { id: 'l', items: [item({ id: 'a' })] } })
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await fetchList()).toHaveLength(1);
    expect(fetchMock).toHaveBeenCalledWith('/api/grocery', { cache: 'no-store' });
  });

  it('returns an empty list when data is missing and throws typed errors', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ success: true })));
    expect(await fetchList()).toEqual([]);

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('net')));
    await expect(fetchList()).rejects.toThrow('no connection');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 401)));
    await expect(fetchList()).rejects.toThrow('Unauthorized');

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('x', { status: 400 })));
    await expect(fetchList()).rejects.toThrow('Request failed (400)');
  });
});

describe('replayQueue', () => {
  it('replays in order and maps local ids to server ids', async () => {
    const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method === 'POST') {
        return jsonResponse({ success: true, data: { id: 'l', items: [item({ id: 'srv-1', name: 'Eggs' })] } });
      }
      return jsonResponse({ success: true });
    });
    vi.stubGlobal('fetch', fetchMock);

    const queue: PendingOp[] = [
      { kind: 'add', localId: 'local-1', name: 'eggs', amount: 6, unit: '', recipeId: 'r1' },
      { kind: 'toggle', itemId: 'local-1', checked: true },
      { kind: 'remove', itemId: 'local-1' },
      { kind: 'clearChecked' },
    ];
    const result = await replayQueue(queue);

    expect(result).toEqual({ remaining: [], synced: true });
    expect(fetchMock.mock.calls.map(([url, init]) => [url, init?.method])).toEqual([
      ['/api/grocery', 'POST'],
      ['/api/grocery?id=srv-1', 'PATCH'],
      ['/api/grocery?id=srv-1', 'DELETE'],
      ['/api/grocery?checked=true', 'DELETE'],
    ]);
    expect(JSON.parse(fetchMock.mock.calls[0][1]!.body as string)).toEqual({
      items: [{ name: 'eggs', amount: 6, unit: '', recipeId: 'r1' }],
    });
    expect(JSON.parse(fetchMock.mock.calls[1][1]!.body as string)).toEqual({ checked: true });
  });

  it('skips ops for local ids that never reached the server', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: { id: 'l', items: [] } }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await replayQueue([
      { kind: 'toggle', itemId: 'local-x', checked: true },
      { kind: 'remove', itemId: 'local-x' },
    ]);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(result).toEqual({ remaining: [], synced: false });
  });

  it('stops and keeps the rest when offline or a server error occurs', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ success: true }))
      .mockResolvedValueOnce(jsonResponse({ error: 'down' }, 503));
    vi.stubGlobal('fetch', fetchMock);
    const queue: PendingOp[] = [
      { kind: 'remove', itemId: 'a' },
      { kind: 'remove', itemId: 'b' },
      { kind: 'clearChecked' },
    ];
    expect(await replayQueue(queue)).toEqual({ remaining: queue.slice(1), synced: true });
  });

  it('keeps everything when unauthorized', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({}, 401)));
    const queue: PendingOp[] = [{ kind: 'clearChecked' }];
    expect(await replayQueue(queue)).toEqual({ remaining: queue, synced: false });
  });

  it('drops permanently rejected operations and continues', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ error: 'gone' }, 404))
      .mockResolvedValueOnce(jsonResponse({ success: true }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await replayQueue([
      { kind: 'remove', itemId: 'a' },
      { kind: 'clearChecked' },
    ]);
    expect(result).toEqual({ remaining: [], synced: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('flushQueue', () => {
  it('does nothing with an empty queue', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await flushQueue();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('replays, clears the queue and refreshes the cache', async () => {
    writeQueue([{ kind: 'clearChecked' }]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) =>
        init?.method
          ? jsonResponse({ success: true })
          : jsonResponse({ success: true, data: { id: 'l', items: [item({ id: 'fresh' })] } })
      )
    );
    await flushQueue();
    expect(readQueue()).toEqual([]);
    expect(readCachedItems().map((i) => i.id)).toEqual(['fresh']);
  });

  it('keeps undelivered operations and the old cache when offline', async () => {
    writeQueue([{ kind: 'clearChecked' }]);
    writeCachedItems([item({ id: 'old' })]);
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    await flushQueue();
    expect(readQueue()).toEqual([{ kind: 'clearChecked' }]);
    expect(readCachedItems().map((i) => i.id)).toEqual(['old']);
  });

  it('ignores a failed refresh after a successful replay', async () => {
    writeQueue([{ kind: 'clearChecked' }]);
    writeCachedItems([item({ id: 'old' })]);
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        if (init?.method) return jsonResponse({ success: true });
        throw new TypeError('offline');
      })
    );
    await expect(flushQueue()).resolves.toBeUndefined();
    expect(readQueue()).toEqual([]);
    expect(readCachedItems().map((i) => i.id)).toEqual(['old']);
  });
});
