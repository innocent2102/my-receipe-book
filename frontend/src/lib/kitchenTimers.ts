/**
 * Kitchen timers: a small store shared by the whole app, so timers keep running while
 * the user moves between pages. Remaining time is always worked out from an absolute
 * `endsAt` timestamp, so a throttled or suspended tab is still accurate when it wakes up.
 * `TimerHost` persists the timers on the device, ticks them and raises the alarms.
 */

import { useSyncExternalStore } from 'react';

export type KitchenTimerStatus = 'idle' | 'running' | 'paused' | 'done';

export type KitchenTimer = {
  id: string;
  /** Descriptive name, usually taken from the cooking step. */
  label: string;
  recipeId?: string;
  recipeTitle?: string;
  /** 0-based index of the cooking step the timer belongs to. */
  step?: number;
  /** The duration the timer was set to; what "reset" goes back to. */
  durationMs: number;
  status: KitchenTimerStatus;
  /** When a running timer runs out (epoch ms). */
  endsAt?: number;
  /** Time left of a paused or idle timer. */
  remainingMs: number;
  /** When a timer ran out (epoch ms). */
  finishedAt?: number;
};

export type NewTimer = Pick<KitchenTimer, 'label' | 'durationMs' | 'recipeId' | 'recipeTitle' | 'step'>;

type State = { timers: KitchenTimer[]; now: number; panelOpen: boolean };

/** Longest a timer can be set or extended to. */
export const MAX_TIMER_MS = 48 * 60 * 60 * 1000;

const clampDuration = (ms: number) => Math.min(MAX_TIMER_MS, Math.max(1000, Math.round(ms)));

const newTimerId = () => `timer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** Time left on a timer at `now`. */
export function remainingMs(timer: KitchenTimer, now: number): number {
  if (timer.status === 'running') return Math.max(0, (timer.endsAt ?? now) - now);
  if (timer.status === 'done') return 0;
  return timer.remainingMs;
}

/** Marks running timers whose time is up as done. */
export function settleTimers(timers: KitchenTimer[], now: number): { timers: KitchenTimer[]; finished: KitchenTimer[] } {
  const finished: KitchenTimer[] = [];
  const next = timers.map((timer) => {
    if (timer.status !== 'running' || (timer.endsAt ?? 0) > now) return timer;
    const done: KitchenTimer = {
      ...timer,
      status: 'done',
      remainingMs: 0,
      endsAt: undefined,
      finishedAt: timer.endsAt ?? now,
    };
    finished.push(done);
    return done;
  });
  return { timers: finished.length ? next : timers, finished };
}

/** Reads timers saved on the device, dropping anything malformed. */
export function restoreTimers(value: unknown): KitchenTimer[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (timer): timer is KitchenTimer =>
      Boolean(timer) &&
      typeof timer.id === 'string' &&
      typeof timer.label === 'string' &&
      typeof timer.durationMs === 'number' &&
      typeof timer.remainingMs === 'number' &&
      ['idle', 'running', 'paused', 'done'].includes(timer.status) &&
      (timer.status !== 'running' || typeof timer.endsAt === 'number')
  );
}

let state: State = { timers: [], now: Date.now(), panelOpen: false };
const listeners = new Set<() => void>();
const finishListeners = new Set<(timers: KitchenTimer[]) => void>();

function setState(next: Partial<State>) {
  state = { ...state, ...next };
  listeners.forEach((listener) => listener());
}

function update(id: string, change: (timer: KitchenTimer, now: number) => KitchenTimer | null) {
  const now = Date.now();
  const timers = state.timers.flatMap((timer) => {
    if (timer.id !== id) return [timer];
    const changed = change(timer, now);
    return changed ? [changed] : [];
  });
  setState({ timers, now });
}

export function subscribeTimers(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const getTimerState = () => state;

/** Called with the timers that just ran out, so the host can raise an alarm. */
export function onTimersFinished(listener: (timers: KitchenTimer[]) => void): () => void {
  finishListeners.add(listener);
  return () => {
    finishListeners.delete(listener);
  };
}

/** Re-evaluates the timers against the clock; the host calls this every second. */
export function tickTimers(now = Date.now()): KitchenTimer[] {
  const { timers, finished } = settleTimers(state.timers, now);
  if (finished.length || timers.some((timer) => timer.status === 'running') || now - state.now >= 1000) {
    setState({ timers, now });
  }
  if (finished.length) finishListeners.forEach((listener) => listener(finished));
  return finished;
}

/** Replaces the timers, e.g. with the ones saved on this device. Expired ones show as done. */
export function loadTimers(timers: KitchenTimer[], now = Date.now()) {
  setState({ timers: settleTimers(timers, now).timers, now });
}

export function startTimer(timer: NewTimer): string {
  const now = Date.now();
  const durationMs = clampDuration(timer.durationMs);
  const created: KitchenTimer = {
    ...timer,
    id: newTimerId(),
    durationMs,
    status: 'running',
    endsAt: now + durationMs,
    remainingMs: durationMs,
  };
  setState({ timers: [...state.timers, created], now });
  return created.id;
}

export function pauseTimer(id: string) {
  update(id, (timer, now) =>
    timer.status === 'running'
      ? { ...timer, status: 'paused', remainingMs: remainingMs(timer, now), endsAt: undefined }
      : timer
  );
}

export function resumeTimer(id: string) {
  update(id, (timer, now) =>
    timer.status === 'paused' || timer.status === 'idle'
      ? { ...timer, status: 'running', endsAt: now + timer.remainingMs }
      : timer
  );
}

/** Back to the full duration, stopped. */
export function resetTimer(id: string) {
  update(id, (timer) => ({
    ...timer,
    status: 'idle',
    remainingMs: timer.durationMs,
    endsAt: undefined,
    finishedAt: undefined,
  }));
}

export function cancelTimer(id: string) {
  update(id, () => null);
}

/** Adds (or with a negative value removes) time; a finished timer starts again with the extra time. */
export function adjustTimer(id: string, deltaMs: number) {
  update(id, (timer, now) => {
    if (timer.status === 'done') {
      if (deltaMs <= 0) return timer;
      const ms = clampDuration(deltaMs);
      return { ...timer, status: 'running', endsAt: now + ms, remainingMs: ms, finishedAt: undefined };
    }
    const left = remainingMs(timer, now);
    const ms = Math.min(MAX_TIMER_MS, Math.max(0, left + deltaMs));
    if (timer.status === 'running') {
      return { ...timer, endsAt: now + ms, durationMs: Math.max(timer.durationMs, ms) };
    }
    return ms > 0 ? { ...timer, remainingMs: ms } : timer;
  });
  tickTimers();
}

/** Removes every timer of a recipe, e.g. when the user finishes cooking it. */
export function cancelRecipeTimers(recipeId: string) {
  setState({ timers: state.timers.filter((timer) => timer.recipeId !== recipeId), now: Date.now() });
}

/** Timers of a recipe that still count down (running or paused). */
export function activeRecipeTimers(recipeId: string): KitchenTimer[] {
  return state.timers.filter(
    (timer) => timer.recipeId === recipeId && (timer.status === 'running' || timer.status === 'paused')
  );
}

export function setTimerPanelOpen(panelOpen: boolean) {
  setState({ panelOpen });
}

/** Clears everything; for tests and signing out. */
export function resetTimerStore() {
  state = { timers: [], now: Date.now(), panelOpen: false };
  listeners.forEach((listener) => listener());
}

export function useKitchenTimers(): State {
  return useSyncExternalStore(subscribeTimers, getTimerState, getTimerState);
}
