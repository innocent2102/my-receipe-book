import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  activeRecipeTimers,
  adjustTimer,
  cancelRecipeTimers,
  getTimerState,
  loadTimers,
  onTimersFinished,
  pauseTimer,
  remainingMs,
  resetTimer,
  resetTimerStore,
  restoreTimers,
  resumeTimer,
  startTimer,
  tickTimers,
} from '@/lib/kitchenTimers';

const NOW = new Date('2024-05-01T12:00:00Z').getTime();
const timer = (id: string) => getTimerState().timers.find((t) => t.id === id)!;
const left = (id: string) => remainingMs(timer(id), Date.now());

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(NOW);
  resetTimerStore();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('kitchen timers', () => {
  it('counts down from an absolute end time and finishes once', () => {
    const finished = vi.fn();
    const stop = onTimersFinished(finished);
    const id = startTimer({ label: 'Pasta', durationMs: 60_000 });

    vi.setSystemTime(NOW + 20_000);
    expect(left(id)).toBe(40_000);
    expect(tickTimers()).toEqual([]);

    // A suspended tab catches up in one go.
    vi.setSystemTime(NOW + 90_000);
    tickTimers();
    tickTimers();
    expect(timer(id)).toMatchObject({ status: 'done', finishedAt: NOW + 60_000 });
    expect(finished).toHaveBeenCalledTimes(1);
    expect(finished.mock.calls[0][0][0]).toMatchObject({ id, label: 'Pasta' });
    stop();
  });

  it('pauses, resumes and resets', () => {
    const id = startTimer({ label: 'Rice', durationMs: 60_000 });
    vi.setSystemTime(NOW + 10_000);
    pauseTimer(id);
    vi.setSystemTime(NOW + 100_000);
    expect(timer(id).status).toBe('paused');
    expect(left(id)).toBe(50_000);
    tickTimers();
    expect(timer(id).status).toBe('paused');

    resumeTimer(id);
    vi.setSystemTime(NOW + 110_000);
    expect(left(id)).toBe(40_000);

    resetTimer(id);
    expect(timer(id)).toMatchObject({ status: 'idle', remainingMs: 60_000 });
    resumeTimer(id);
    expect(timer(id).status).toBe('running');
  });

  it('extends or shortens the remaining time and restarts a finished timer', () => {
    const id = startTimer({ label: 'Eggs', durationMs: 120_000 });
    adjustTimer(id, 60_000);
    expect(left(id)).toBe(180_000);
    adjustTimer(id, -60_000);
    expect(left(id)).toBe(120_000);

    adjustTimer(id, -10 * 60_000);
    expect(timer(id).status).toBe('done');

    adjustTimer(id, 5 * 60_000);
    expect(timer(id).status).toBe('running');
    expect(left(id)).toBe(300_000);
  });

  it('runs several timers independently', () => {
    const a = startTimer({ label: 'A', durationMs: 30_000, recipeId: 'r1' });
    const b = startTimer({ label: 'B', durationMs: 90_000, recipeId: 'r1' });
    const c = startTimer({ label: 'C', durationMs: 90_000, recipeId: 'r2' });
    pauseTimer(b);

    vi.setSystemTime(NOW + 45_000);
    tickTimers();
    expect(timer(a).status).toBe('done');
    expect(timer(b).status).toBe('paused');
    expect(timer(c).status).toBe('running');
    expect(activeRecipeTimers('r1').map((t) => t.id)).toEqual([b]);

    cancelRecipeTimers('r1');
    expect(getTimerState().timers.map((t) => t.id)).toEqual([c]);
  });

  it('restores saved timers, showing those that ran out while away as done', () => {
    const saved = [
      { id: 'x', label: 'Bread', durationMs: 60_000, status: 'running', endsAt: NOW - 1_000, remainingMs: 60_000 },
      { id: 'y', label: 'Soup', durationMs: 60_000, status: 'running', endsAt: NOW + 30_000, remainingMs: 60_000 },
      { id: 'z', label: 'Broken', status: 'running' },
      'nonsense',
    ];
    loadTimers(restoreTimers(saved));

    expect(getTimerState().timers.map((t) => [t.id, t.status])).toEqual([
      ['x', 'done'],
      ['y', 'running'],
    ]);
    expect(left('y')).toBe(30_000);
    expect(restoreTimers(null)).toEqual([]);
  });
});
