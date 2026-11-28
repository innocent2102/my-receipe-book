import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  debounce,
  deepClone,
  formatDate,
  formatTime,
  generateId,
  isValidEmail,
} from '@shared/utils';

afterEach(() => {
  vi.useRealTimers();
});

describe('shared utils', () => {
  it.each([
    [0, '0 min'],
    [45, '45 min'],
    [60, '1h'],
    [95, '1h 35min'],
    [120, '2h'],
  ])('formatTime(%i) = %s', (minutes, expected) => {
    expect(formatTime(minutes)).toBe(expected);
  });

  it('formatDate accepts dates and strings', () => {
    expect(formatDate(new Date(2024, 0, 15))).toBe('January 15, 2024');
    expect(formatDate('2024-03-05T12:00:00')).toBe('March 5, 2024');
  });

  it.each([
    ['user@example.com', true],
    ['a.b@sub.domain.pl', true],
    ['no-at.example.com', false],
    ['user@nodot', false],
    ['us er@example.com', false],
    ['', false],
  ])('isValidEmail(%s) = %s', (email, expected) => {
    expect(isValidEmail(email)).toBe(expected);
  });

  it('deepClone produces an independent copy', () => {
    const source = { a: 1, nested: { list: [1, 2] } };
    const copy = deepClone(source);
    copy.nested.list.push(3);
    expect(copy).not.toBe(source);
    expect(source.nested.list).toEqual([1, 2]);
  });

  it('debounce runs only the last call after the wait', () => {
    vi.useFakeTimers();
    const fn = vi.fn();
    const debounced = debounce(fn, 100);
    debounced('a');
    vi.advanceTimersByTime(50);
    debounced('b');
    vi.advanceTimersByTime(99);
    expect(fn).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    expect(fn).toHaveBeenCalledWith('b');
    debounced('c');
    vi.advanceTimersByTime(100);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('generateId returns unique ids', () => {
    const ids = new Set(Array.from({ length: 500 }, () => generateId()));
    expect(ids.size).toBe(500);
    expect([...ids][0]).toMatch(/^\d+-[a-z0-9]+$/);
  });
});
