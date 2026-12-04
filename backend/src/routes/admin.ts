import { Router } from 'express';
import { getDatabase, isDbAvailable } from '../database.js';
import { isAdminEmail } from '../admin.js';
import { recipeUserEmail, requireAdmin, requireRecipeUser } from '../recipeAuth.js';

const router = Router();

/** Newest entries returned to the panel per list; summaries still cover every entry. */
export const ADMIN_FEEDBACK_LIMIT = 500;

type FeedbackRow = {
  id: string;
  user_id: string;
  user_email: string | null;
  rating: number;
  comment: string | null;
  page: string | null;
  user_agent: string | null;
  created_at: string;
};

/** Whether the current user is an admin, so the UI can show the admin panel entry. */
router.get('/me', (req, res) => {
  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  return res.json({ success: true, data: { isAdmin: isAdminEmail(recipeUserEmail(req)) } });
});

/** Every user's feedback, newest first, with a rating summary. Admins only. */
router.get('/feedback', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  if (!requireAdmin(req, res)) return;

  const db = getDatabase();
  const rows = db
    .prepare(`SELECT * FROM feedback ORDER BY created_at DESC, rowid DESC LIMIT ?`)
    .all(ADMIN_FEEDBACK_LIMIT) as FeedbackRow[];

  const counts = db
    .prepare(`SELECT rating, COUNT(*) AS count FROM feedback GROUP BY rating`)
    .all() as { rating: number; count: number }[];

  const ratingCounts: Record<string, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
  let total = 0;
  let sum = 0;
  for (const { rating, count } of counts) {
    ratingCounts[rating] = count;
    total += count;
    sum += rating * count;
  }

  return res.json({
    success: true,
    data: {
      items: rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        userEmail: row.user_email,
        rating: row.rating,
        comment: row.comment,
        page: row.page,
        userAgent: row.user_agent,
        createdAt: row.created_at,
      })),
      summary: {
        count: total,
        averageRating: total ? Math.round((sum / total) * 10) / 10 : null,
        ratingCounts,
      },
    },
  });
});

type ImportReportRow = {
  id: string;
  user_id: string;
  user_email: string | null;
  method: string;
  source_url: string | null;
  ai_used: number;
  error_code: string | null;
  comment: string | null;
  draft: string | null;
  created_at: string;
};

function parseDraft(raw: string | null): unknown {
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Reports of imports that went wrong, newest first, with the imported recipe. Admins only. */
router.get('/import-reports', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  if (!requireAdmin(req, res)) return;

  const db = getDatabase();
  const rows = db
    .prepare(`SELECT * FROM import_reports ORDER BY created_at DESC, rowid DESC LIMIT ?`)
    .all(ADMIN_FEEDBACK_LIMIT) as ImportReportRow[];
  const { count } = db.prepare(`SELECT COUNT(*) AS count FROM import_reports`).get() as { count: number };

  return res.json({
    success: true,
    data: {
      items: rows.map((row) => ({
        id: row.id,
        userId: row.user_id,
        userEmail: row.user_email,
        method: row.method,
        sourceUrl: row.source_url,
        aiUsed: row.ai_used === 1,
        errorCode: row.error_code,
        comment: row.comment,
        draft: parseDraft(row.draft),
        createdAt: row.created_at,
      })),
      count,
    },
  });
});

export default router;
