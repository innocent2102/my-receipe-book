'use client';

import { useEffect, useState } from 'react';
import { isOnlineNow } from './useOnline';

/** Mirrors `AI_FEATURES` in backend/src/aiFeatures.ts. */
export type AiFeature = 'url_import_fallback' | 'url_import_retry';

export type AiFeatureAccess = Record<AiFeature, boolean>;

export const NO_AI_FEATURES: AiFeatureAccess = {
  url_import_fallback: false,
  url_import_retry: false,
};

/**
 * Which AI features the signed-in user can use. Until the answer arrives - and when it
 * cannot be loaded - every AI feature counts as unavailable.
 */
export function useAiFeatures(enabled = true): AiFeatureAccess {
  const [access, setAccess] = useState<AiFeatureAccess>(NO_AI_FEATURES);

  useEffect(() => {
    if (!enabled || !isOnlineNow()) return;
    let cancelled = false;
    fetch('/api/ai-features')
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (cancelled || !body?.data) return;
        setAccess({
          url_import_fallback: body.data.url_import_fallback === true,
          url_import_retry: body.data.url_import_retry === true,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return access;
}
