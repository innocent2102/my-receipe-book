import { Router } from 'express';
import { randomUUID } from 'crypto';
import { getDatabase, isDbAvailable } from '../database.js';
import { recipeUserEmail, requireRecipeUser } from '../recipeAuth.js';
import { logger } from '../logging/index.js';
import { FEEDBACK_COMMENT_MAX } from './feedback.js';

const router = Router();

export const IMPORT_METHODS = ['url', 'photo'] as const;
export type ImportMethod = (typeof IMPORT_METHODS)[number];

const SOURCE_URL_MAX = 2000;
/** Generous for a recipe, small enough that a report cannot fill the database. */
export const IMPORT_REPORT_DRAFT_MAX = 200_000;
const ERROR_CODE_PATTERN = /^[a-z_]{1,64}$/;

type ImportReportInput = {
  method: ImportMethod;
  sourceUrl: string | null;
  aiUsed: boolean;
  errorCode: string | null;
  comment: string | null;
  draft: string | null;
};

function optionalText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

/** Validates an untrusted report; returns an error message when it cannot be stored. */
function normalizeImportReportInput(body: unknown): ImportReportInput | string {
  if (!body || typeof body !== 'object') return 'Invalid request body';
  const input = body as Record<string, unknown>;

  if (!IMPORT_METHODS.includes(input.method as ImportMethod)) {
    return 'Method must be "url" or "photo"';
  }

  if (input.comment !== undefined && input.comment !== null && typeof input.comment !== 'string') {
    return 'Comment must be text';
  }
  if (typeof input.comment === 'string' && input.comment.trim().length > FEEDBACK_COMMENT_MAX) {
    return `Comment must be at most ${FEEDBACK_COMMENT_MAX} characters`;
  }

  const errorCode = input.errorCode ?? null;
  if (errorCode !== null && (typeof errorCode !== 'string' || !ERROR_CODE_PATTERN.test(errorCode))) {
    return 'Invalid error code';
  }

  let draft: string | null = null;
  if (input.draft !== undefined && input.draft !== null) {
    const candidate = input.draft as Record<string, unknown>;
    if (typeof candidate !== 'object' || Array.isArray(candidate) || typeof candidate.title !== 'string') {
      return 'Draft must be a recipe with a title';
    }
    draft = JSON.stringify(candidate);
    if (draft.length > IMPORT_REPORT_DRAFT_MAX) return 'Draft is too large';
  }

  const sourceUrl = optionalText(input.sourceUrl, SOURCE_URL_MAX);
  if (!draft && !errorCode) {
    return 'A report needs the imported draft or the error code';
  }

  return {
    method: input.method as ImportMethod,
    sourceUrl,
    aiUsed: input.aiUsed === true,
    errorCode,
    comment: optionalText(input.comment, FEEDBACK_COMMENT_MAX),
    draft,
  };
}

/**
 * POST reports that an import did not work as expected:
 * `{ method, sourceUrl?, aiUsed?, errorCode?, comment?, draft? }` - `draft` is the recipe the
 * importer produced, `errorCode` the reason a failed import gave.
 */
router.post('/', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const input = normalizeImportReportInput(req.body);
  if (typeof input === 'string') {
    return res.status(400).json({ success: false, error: input });
  }

  const id = randomUUID();
  const createdAt = new Date().toISOString();
  getDatabase()
    .prepare(
      `INSERT INTO import_reports
         (id, user_id, user_email, method, source_url, ai_used, error_code, comment, draft, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      userId,
      recipeUserEmail(req),
      input.method,
      input.sourceUrl,
      input.aiUsed ? 1 : 0,
      input.errorCode,
      input.comment,
      input.draft,
      createdAt
    );

  logger.info('recipe_import.reported', {
    reportId: id,
    method: input.method,
    sourceUrl: input.sourceUrl,
    aiUsed: input.aiUsed,
    errorCode: input.errorCode,
    hasDraft: input.draft !== null,
    hasComment: input.comment !== null,
  });

  return res.status(201).json({ success: true, data: { id, createdAt } });
});

export default router;
