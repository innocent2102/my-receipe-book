import { describe, expect, it } from 'vitest';
import { addDays, isoDate, startOfWeek, weekDays } from '@/lib/week';

describe('week helpers', () => {
  it('isoDate formats the local calendar date with zero padding', () => {
    expect(isoDate(new Date(2024, 0, 5, 23, 59))).toBe('2024-01-05');
    expect(isoDate(new Date(2024, 11, 31, 0, 0))).toBe('2024-12-31');
  });

  it('startOfWeek returns the Monday of the week at midnight', () => {
    // 2024-03-14 is a Thursday
    const monday = startOfWeek(new Date(2024, 2, 14, 15, 30));
    expect(isoDate(monday)).toBe('2024-03-11');
    expect(monday.getHours()).toBe(0);
  });

  it('startOfWeek treats Sunday as the end of the week', () => {
    expect(isoDate(startOfWeek(new Date(2024, 2, 17)))).toBe('2024-03-11');
    expect(isoDate(startOfWeek(new Date(2024, 2, 11)))).toBe('2024-03-11');
  });

  it('addDays accepts strings and dates, crossing months and years', () => {
    expect(isoDate(addDays('2024-02-28', 1))).toBe('2024-02-29');
    expect(isoDate(addDays('2023-12-31', 1))).toBe('2024-01-01');
    expect(isoDate(addDays(new Date(2024, 0, 1), -1))).toBe('2023-12-31');
  });

  it('addDays does not mutate a Date argument', () => {
    const date = new Date(2024, 0, 1);
    addDays(date, 5);
    expect(isoDate(date)).toBe('2024-01-01');
  });

  it('weekDays lists seven consecutive days', () => {
    expect(weekDays('2024-12-30')).toEqual([
      '2024-12-30',
      '2024-12-31',
      '2025-01-01',
      '2025-01-02',
      '2025-01-03',
      '2025-01-04',
      '2025-01-05',
    ]);
  });
});
