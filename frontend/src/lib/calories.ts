'use client';

import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { readLocal, writeLocal } from './localDb';
import { useLocalUserId } from './useLocalUser';
import { isOnlineNow, useOnline } from './useOnline';

/** Mirrors `UserSettings` in backend/src/routes/userSettings.ts. */
export type CalorieSettings = {
  /** Calorie counting is on by default; when turned off, calories are hidden everywhere in the app. */
  calorieTracking: boolean;
  dailyCalorieLimit: number;
};

/** What the server reports for users who never changed their settings. */
export const DEFAULT_CALORIE_SETTINGS: CalorieSettings = {
  calorieTracking: true,
  dailyCalorieLimit: 2000,
};
/** Used until the user's settings are known, so calories never flash up for users who turned them off. */
const UNKNOWN_CALORIE_SETTINGS: CalorieSettings = {
  ...DEFAULT_CALORIE_SETTINGS,
  calorieTracking: false,
};
export const MIN_DAILY_CALORIE_LIMIT = 500;
export const MAX_DAILY_CALORIE_LIMIT = 10_000;

const CACHE_KEY = 'settings.calories';

export function isValidDailyLimit(value: unknown): value is number {
  return (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= MIN_DAILY_CALORIE_LIMIT &&
    value <= MAX_DAILY_CALORIE_LIMIT
  );
}

function parseSettings(value: unknown): CalorieSettings | null {
  if (!value || typeof value !== 'object') return null;
  const node = value as Record<string, unknown>;
  if (typeof node.calorieTracking !== 'boolean') return null;
  return {
    calorieTracking: node.calorieTracking,
    dailyCalorieLimit: isValidDailyLimit(node.dailyCalorieLimit)
      ? node.dailyCalorieLimit
      : DEFAULT_CALORIE_SETTINGS.dailyCalorieLimit,
  };
}

/** Keeps every mounted hook in step when one of them saves new settings. */
const listeners = new Set<(userId: string, settings: CalorieSettings) => void>();

/**
 * The user's calorie settings: the copy on this device first, then the server's. Tracking
 * is on by default, but until the settings are known it counts as off, so nothing
 * calorie-related flashes up for users who turned calories off.
 */
export function useCalorieSettings() {
  const userId = useLocalUserId();
  const { status } = useSession();
  const online = useOnline();
  const [settings, setSettings] = useState<CalorieSettings>(UNKNOWN_CALORIE_SETTINGS);

  useEffect(() => {
    if (!userId) {
      setSettings(UNKNOWN_CALORIE_SETTINGS);
      return undefined;
    }
    let active = true;
    const load = async () => {
      const cached = parseSettings(await readLocal(userId, CACHE_KEY).catch(() => null));
      if (active && cached) setSettings(cached);
      if (status !== 'authenticated' || !online || !isOnlineNow()) return;
      try {
        const res = await fetch('/api/user-settings', { cache: 'no-store' });
        if (!res.ok) return;
        const fresh = parseSettings(((await res.json()) as { data?: unknown })?.data);
        if (!active || !fresh) return;
        setSettings(fresh);
        await writeLocal(userId, CACHE_KEY, fresh);
      } catch {
        // The device's copy is good enough; without one, calories stay hidden.
      }
    };
    void load();

    const listener = (changedUser: string, next: CalorieSettings) => {
      if (changedUser === userId) setSettings(next);
    };
    listeners.add(listener);
    return () => {
      active = false;
      listeners.delete(listener);
    };
  }, [userId, status, online]);

  /** Saves the changed settings on the server; resolves to false when that failed. */
  const save = useCallback(
    async (changes: Partial<CalorieSettings>): Promise<boolean> => {
      if (!userId) return false;
      try {
        const res = await fetch('/api/user-settings', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(changes),
        });
        const saved = res.ok ? parseSettings(((await res.json()) as { data?: unknown })?.data) : null;
        if (!saved) return false;
        await writeLocal(userId, CACHE_KEY, saved);
        listeners.forEach((listener) => listener(userId, saved));
        return true;
      } catch {
        return false;
      }
    },
    [userId]
  );

  return { settings, save };
}

/** Mirrors `MAX_SERVING_CALORIES` in backend/src/routes/recipes.ts. */
export const MAX_SERVING_CALORIES = 20_000;

/**
 * The calories typed into the recipe form: '' means "not set", a whole number from 1 to
 * MAX_SERVING_CALORIES is valid, anything else is `null` (invalid).
 */
export function parseCaloriesInput(value: string): number | undefined | null {
  const trimmed = value.trim();
  if (!trimmed) return undefined;
  if (!/^\d+$/.test(trimmed)) return null;
  const number = Number(trimmed);
  return number >= 1 && number <= MAX_SERVING_CALORIES ? number : null;
}

/** A planned meal's calories: the recipe's calories per serving times the planned servings (one by default). */
export function mealCalories(calories: number | undefined, servings?: number): number | undefined {
  if (typeof calories !== 'number' || calories <= 0) return undefined;
  return calories * (servings && servings > 0 ? servings : 1);
}

/** Calories of one day's plan, counting each meal's planned servings. */
export function dayCalories(
  meals: { calories?: number; servings?: number }[]
): { total: number; missing: number } {
  let total = 0;
  let missing = 0;
  for (const meal of meals) {
    const calories = mealCalories(meal.calories, meal.servings);
    if (calories === undefined) missing += 1;
    else total += calories;
  }
  return { total, missing };
}

export type CalorieEstimateErrorCode =
  | 'missing_ingredients'
  | 'no_estimate'
  | 'rate_limited'
  | 'ai_unavailable'
  | 'ai_not_entitled'
  | 'network'
  | 'generic';

const KNOWN_CODES: CalorieEstimateErrorCode[] = [
  'missing_ingredients',
  'no_estimate',
  'rate_limited',
  'ai_unavailable',
  'ai_not_entitled',
];

export class CalorieEstimateError extends Error {
  constructor(public readonly code: CalorieEstimateErrorCode) {
    super(code);
    this.name = 'CalorieEstimateError';
  }
}

export type CalorieEstimate<R = unknown> = {
  caloriesPerServing: number;
  totalCalories: number;
  servings: number;
  /** The saved recipe with its new calories, when a saved recipe was estimated. */
  recipe?: R;
};

export type CalorieEstimateRequest =
  | { recipeId: string }
  | {
      title: string;
      servings?: number;
      ingredients: { name: string; amount: number; unit: string }[];
    };

/** Asks the AI to count calories; throws a CalorieEstimateError with a known code. */
export async function requestCalorieEstimate<R = unknown>(
  request: CalorieEstimateRequest
): Promise<CalorieEstimate<R>> {
  let res: Response;
  try {
    res = await fetch('/api/recipes/calorie-estimate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
    });
  } catch {
    throw new CalorieEstimateError('network');
  }

  const body = (await res.json().catch(() => ({}))) as {
    success?: boolean;
    code?: string;
    data?: CalorieEstimate<R>;
  };
  if (!res.ok || !body.success || typeof body.data?.caloriesPerServing !== 'number') {
    const code = KNOWN_CODES.find((known) => known === body.code) ?? 'generic';
    throw new CalorieEstimateError(code);
  }
  return body.data;
}
