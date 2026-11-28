import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearOffline, readOffline, writeOffline } from '@/lib/offlineStore';

afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
});

describe('offlineStore', () => {
  it('round-trips JSON values under a namespaced key', () => {
    writeOffline('list', [{ a: 1 }]);
    expect(localStorage.getItem('recipe-book.offline.list')).toBe('[{"a":1}]');
    expect(readOffline('list')).toEqual([{ a: 1 }]);
    clearOffline('list');
    expect(readOffline('list')).toBeNull();
  });

  it('returns null for missing or corrupt entries', () => {
    expect(readOffline('missing')).toBeNull();
    localStorage.setItem('recipe-book.offline.bad', '{oops');
    expect(readOffline('bad')).toBeNull();
  });

  it('never throws when storage fails', () => {
    const boom = () => {
      throw new Error('quota');
    };
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(boom);
    vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(boom);
    expect(() => writeOffline('k', 1)).not.toThrow();
    expect(() => clearOffline('k')).not.toThrow();
  });
});
