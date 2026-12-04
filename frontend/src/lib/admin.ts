'use client';

import { useSession } from 'next-auth/react';
import { useEffect, useState } from 'react';
import { isOnlineNow } from './useOnline';
import type { ImportedRecipeDraft } from './importDraft';

export type FeedbackEntry = {
  id: string;
  userId: string;
  userEmail: string | null;
  rating: number;
  comment: string | null;
  page: string | null;
  userAgent: string | null;
  createdAt: string;
};

export type FeedbackSummary = {
  count: number;
  averageRating: number | null;
  ratingCounts: Record<'1' | '2' | '3' | '4' | '5', number>;
};

export type AdminFeedback = { items: FeedbackEntry[]; summary: FeedbackSummary };

export type ImportReportEntry = {
  id: string;
  userId: string;
  userEmail: string | null;
  method: 'url' | 'photo';
  sourceUrl: string | null;
  aiUsed: boolean;
  errorCode: string | null;
  comment: string | null;
  /** The recipe the importer produced; `null` when the import failed. */
  draft: Partial<ImportedRecipeDraft> | null;
  createdAt: string;
};

export type AdminImportReports = { items: ImportReportEntry[]; count: number };

/** Mirrors FEEDBACK_COMMENT_MAX in backend/src/routes/feedback.ts. */
export const FEEDBACK_COMMENT_MAX = 2000;

const ADMIN_CACHE_PREFIX = 'recipe-book.isAdmin.';

function readCachedAdmin(userId: string | undefined): boolean | null {
  if (!userId || typeof window === 'undefined') return null;
  const cached = window.sessionStorage.getItem(ADMIN_CACHE_PREFIX + userId);
  return cached === null ? null : cached === 'true';
}

/**
 * Whether the signed-in user is an admin. The admin list stays on the backend; only this
 * yes/no answer reaches the browser and is remembered for the tab session. Counts as `false`
 * until it is known. Pass `enabled = false` to postpone the request, e.g. until a menu opens.
 */
export function useIsAdmin(enabled = true): boolean {
  const { data: session } = useSession();
  const userId = session?.user?.id;
  const [isAdmin, setIsAdmin] = useState(() => readCachedAdmin(userId) ?? false);

  useEffect(() => {
    const cached = readCachedAdmin(userId);
    if (cached !== null) {
      setIsAdmin(cached);
      return;
    }
    setIsAdmin(false);
    if (!userId || !enabled || !isOnlineNow()) return;

    let cancelled = false;
    fetch('/api/admin/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (cancelled || typeof body?.data?.isAdmin !== 'boolean') return;
        window.sessionStorage.setItem(ADMIN_CACHE_PREFIX + userId, String(body.data.isAdmin));
        setIsAdmin(body.data.isAdmin);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [userId, enabled]);

  return isAdmin;
}
