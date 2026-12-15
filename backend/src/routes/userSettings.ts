import { Router } from 'express';
import type { Database } from 'better-sqlite3';
import { getDatabase, isDbAvailable } from '../database.js';
import { requireRecipeUser } from '../recipeAuth.js';
import { reportError } from '../logging/index.js';

const router = Router();

export const DEFAULT_CALORIE_TRACKING = true;
export const DEFAULT_DAILY_CALORIE_LIMIT = 2000;
export const MIN_DAILY_CALORIE_LIMIT = 500;
export const MAX_DAILY_CALORIE_LIMIT = 10_000;

type SettingsRow = { calorie_tracking: number; daily_calorie_limit: number | null };

export type UserSettings = {
  /** Calorie counting is on by default; users who do not care can turn it off and never see calories. */
  calorieTracking: boolean;
  dailyCalorieLimit: number;
};

function loadSettings(db: Database, userId: string): UserSettings {
  const row = db
    .prepare('SELECT calorie_tracking, daily_calorie_limit FROM user_settings WHERE user_id = ?')
    .get(userId) as SettingsRow | undefined;
  return {
    calorieTracking: row ? row.calorie_tracking === 1 : DEFAULT_CALORIE_TRACKING,
    dailyCalorieLimit: row?.daily_calorie_limit ?? DEFAULT_DAILY_CALORIE_LIMIT,
  };
}

/** The signed-in user's preferences, with defaults when nothing was saved yet. */
router.get('/', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  try {
    return res.json({ success: true, data: loadSettings(getDatabase() as Database, userId) });
  } catch (e) {
    reportError(e, 'Failed to load user settings');
    return res.status(500).json({ success: false, error: 'Failed to load settings' });
  }
});

/** Updates the given preferences; omitted fields keep their current value. */
router.put('/', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const body = (req.body ?? {}) as { calorieTracking?: unknown; dailyCalorieLimit?: unknown };
  if (body.calorieTracking !== undefined && typeof body.calorieTracking !== 'boolean') {
    return res.status(400).json({ success: false, error: 'calorieTracking must be true or false' });
  }
  if (body.dailyCalorieLimit !== undefined) {
    const limit = body.dailyCalorieLimit;
    if (
      typeof limit !== 'number' ||
      !Number.isInteger(limit) ||
      limit < MIN_DAILY_CALORIE_LIMIT ||
      limit > MAX_DAILY_CALORIE_LIMIT
    ) {
      return res.status(400).json({
        success: false,
        error: `The daily limit must be a whole number from ${MIN_DAILY_CALORIE_LIMIT} to ${MAX_DAILY_CALORIE_LIMIT} kcal`,
      });
    }
  }

  const db = getDatabase() as Database;
  try {
    const current = loadSettings(db, userId);
    const next: UserSettings = {
      calorieTracking: (body.calorieTracking as boolean | undefined) ?? current.calorieTracking,
      dailyCalorieLimit: (body.dailyCalorieLimit as number | undefined) ?? current.dailyCalorieLimit,
    };
    db.prepare(
      `INSERT INTO user_settings (user_id, calorie_tracking, daily_calorie_limit, updated_at)
       VALUES (@user_id, @calorie_tracking, @daily_calorie_limit, @updated_at)
       ON CONFLICT(user_id) DO UPDATE SET
         calorie_tracking = excluded.calorie_tracking,
         daily_calorie_limit = excluded.daily_calorie_limit,
         updated_at = excluded.updated_at`
    ).run({
      user_id: userId,
      calorie_tracking: next.calorieTracking ? 1 : 0,
      daily_calorie_limit: next.dailyCalorieLimit,
      updated_at: new Date().toISOString(),
    });
    return res.json({ success: true, data: next });
  } catch (e) {
    reportError(e, 'Failed to save user settings');
    return res.status(500).json({ success: false, error: 'Failed to save settings' });
  }
});

export default router;
