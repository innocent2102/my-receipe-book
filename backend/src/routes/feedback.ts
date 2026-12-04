import { Router } from 'express';
import { randomUUID } from 'crypto';
import { getDatabase, isDbAvailable } from '../database.js';
import { recipeUserEmail, requireRecipeUser } from '../recipeAuth.js';
import { logger } from '../logging/index.js';

const router = Router();

export const FEEDBACK_COMMENT_MAX = 2000;
const PAGE_MAX = 300;
const USER_AGENT_MAX = 500;

type FeedbackInput = {
  rating: number;
  comment: string | null;
  page: string | null;
  userAgent: string | null;
};

function optionalText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

/** Validates untrusted feedback; returns an error message when it cannot be stored. */
function normalizeFeedbackInput(body: unknown): FeedbackInput | string {
  if (!body || typeof body !== 'object') return 'Invalid request body';
  const input = body as Record<string, unknown>;

  const { rating } = input;
  if (typeof rating !== 'number' || !Number.isInteger(rating) || rating < 1 || rating > 5) {
    return 'Rating must be a whole number from 1 to 5';
  }

  if (input.comment !== undefined && input.comment !== null && typeof input.comment !== 'string') {
    return 'Comment must be text';
  }
  if (typeof input.comment === 'string' && input.comment.trim().length > FEEDBACK_COMMENT_MAX) {
    return `Comment must be at most ${FEEDBACK_COMMENT_MAX} characters`;
  }

  return {
    rating,
    comment: optionalText(input.comment, FEEDBACK_COMMENT_MAX),
    page: optionalText(input.page, PAGE_MAX),
    userAgent: optionalText(input.userAgent, USER_AGENT_MAX),
  };
}

/** POST sends feedback about the app: `{ rating: 1-5, comment?, page?, userAgent? }`. */
router.post('/', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const input = normalizeFeedbackInput(req.body);
  if (typeof input === 'string') {
    return res.status(400).json({ success: false, error: input });
  }

  const id = randomUUID();
  const createdAt = new Date().toISOString();
  getDatabase()
    .prepare(
      `INSERT INTO feedback (id, user_id, user_email, rating, comment, page, user_agent, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(id, userId, recipeUserEmail(req), input.rating, input.comment, input.page, input.userAgent, createdAt);

  logger.info('feedback.received', { rating: input.rating, hasComment: input.comment !== null, page: input.page });

  return res.status(201).json({ success: true, data: { id, createdAt } });
});

export default router;
