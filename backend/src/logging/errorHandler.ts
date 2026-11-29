import * as Sentry from '@sentry/node';
import type { ErrorRequestHandler } from 'express';
import { logger, type LogContext } from './logger.js';

/**
 * Single entry point for unexpected errors: logs them and forwards them to error
 * monitoring. Routes call this instead of talking to the logger or Sentry directly.
 */
export function reportError(error: unknown, message: string, context: LogContext = {}): void {
  logger.error(message, { ...context, err: error });
  Sentry.captureException(error, { extra: { message, ...context } });
}

function statusOf(error: unknown): number {
  if (error && typeof error === 'object') {
    const { status, statusCode } = error as { status?: unknown; statusCode?: unknown };
    const value = typeof status === 'number' ? status : statusCode;
    if (typeof value === 'number' && value >= 400 && value < 600) return value;
  }
  return 500;
}

const CLIENT_MESSAGES: Record<number, string> = {
  400: 'Invalid request body',
  413: 'Request body too large',
  415: 'Unsupported request body',
};

/**
 * Last Express middleware. Client mistakes (e.g. malformed JSON) are answered with
 * their own status and a warning; everything else is reported and hidden behind a 500.
 */
export const errorMiddleware: ErrorRequestHandler = (err, req, res, next) => {
  if (res.headersSent) {
    next(err);
    return;
  }

  const status = statusOf(err);
  const request = { method: req.method, path: req.path };

  if (status < 500) {
    logger.warn('request.rejected', {
      ...request,
      status,
      type: (err as { type?: unknown })?.type,
      reason: err instanceof Error ? err.message : String(err),
    });
    res.status(status).json({ success: false, error: CLIENT_MESSAGES[status] ?? 'Bad request' });
    return;
  }

  reportError(err, 'request.failed', request);
  res.status(500).json({ success: false, error: 'Internal server error' });
};
