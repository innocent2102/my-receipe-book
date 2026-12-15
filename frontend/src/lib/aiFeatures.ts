'use client';

import { useEffect, useState } from 'react';
import { isOnlineNow } from './useOnline';

/** Mirrors `AI_FEATURES` in backend/src/aiFeatures.ts. */
export type AiFeature =
  | 'url_import_fallback'
  | 'url_import_retry'
  | 'photo_import'
  | 'image_search'
  | 'calorie_estimate'
  | 'youtube_import';

export type AiFeatureAccess = Record<AiFeature, boolean>;

export const NO_AI_FEATURES: AiFeatureAccess = {
  url_import_fallback: false,
  url_import_retry: false,
  photo_import: false,
  image_search: false,
  calorie_estimate: false,
  youtube_import: false,
};

const AI_FEATURE_IDS = Object.keys(NO_AI_FEATURES) as AiFeature[];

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
        setAccess(
          Object.fromEntries(
            AI_FEATURE_IDS.map((feature) => [feature, body.data[feature] === true])
          ) as AiFeatureAccess
        );
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return access;
}
