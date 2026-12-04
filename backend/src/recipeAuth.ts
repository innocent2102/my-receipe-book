import type { Request, Response } from 'express';
import { isAdminEmail } from './admin.js';

/**
 * Trust boundary: only the Next.js server should call the recipes API, with a shared
 * secret when RECIPES_PROXY_SECRET is set. X-User-Id must match the logged-in user
 * the proxy resolved from the session.
 */
export function requireRecipeUser(req: Request, res: Response): string | null {
  const proxySecret = process.env.RECIPES_PROXY_SECRET?.trim();
  if (proxySecret) {
    const got = req.get('x-recipes-proxy-secret');
    if (!got || got !== proxySecret) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return null;
    }
  }

  const userId = req.get('x-user-id')?.trim();
  if (!userId) {
    res.status(401).json({ success: false, error: 'Missing user' });
    return null;
  }

  return userId;
}

/** The signed-in user's e-mail, forwarded by the proxy as X-User-Email (same trust as X-User-Id). */
export function recipeUserEmail(req: Request): string | null {
  const email = req.get('x-user-email')?.trim().toLowerCase();
  return email || null;
}

/** Like `requireRecipeUser`, but also answers 403 unless the user's e-mail is in ADMIN_EMAILS. */
export function requireAdmin(req: Request, res: Response): { userId: string; email: string } | null {
  const userId = requireRecipeUser(req, res);
  if (!userId) return null;

  const email = recipeUserEmail(req);
  if (!email || !isAdminEmail(email)) {
    res.status(403).json({ success: false, error: 'Forbidden' });
    return null;
  }

  return { userId, email };
}

