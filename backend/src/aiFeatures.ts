import { recipeAiConfigFromEnv } from './recipeAi/index.js';

/**
 * Every feature that calls an AI model. AI features are meant to become paid, so new AI
 * code must add an entry here and check `canUseAiFeature` before calling the model.
 */
export const AI_FEATURES = {
  /** A link import falls back to the AI when the page has no usable recipe data. */
  url_import_fallback: 'AI reads recipe pages without usable structured data during a link import',
  /** "Import again with AI" re-reads a page on the user's request. */
  url_import_retry: 'AI re-reads a page on request after a disappointing import',
  /** A photo of a recipe (e.g. a cookbook page) is read by the AI and turned into a draft. */
  photo_import: 'AI reads a photo of a printed recipe and turns it into a recipe draft',
  /** A recipe without a picture gets photo suggestions the AI finds on the web. */
  image_search: 'AI searches the web for existing photos of a dish for a recipe without a picture',
  /** The calories of a serving are estimated by the AI from the recipe's ingredients. */
  calorie_estimate: 'AI estimates the calories of a serving from the ingredients of a recipe',
  /** A YouTube video without a linked recipe page is read from its description by the AI. */
  youtube_import: 'AI reads the recipe from the description of a YouTube video',
} as const;

export type AiFeature = keyof typeof AI_FEATURES;

export const AI_FEATURE_IDS = Object.keys(AI_FEATURES) as AiFeature[];

/**
 * AI credits one successful use of a feature costs. Shown to the user before an AI step they
 * have to confirm; nothing is charged for a failed attempt.
 */
export const AI_CREDIT_COST: Record<AiFeature, number> = {
  url_import_fallback: 1,
  url_import_retry: 1,
  photo_import: 1,
  image_search: 1,
  calorie_estimate: 1,
  youtube_import: 1,
};

/** Decides whether a user is entitled to an AI feature, e.g. from their subscription. */
export type AiEntitlementPolicy = (userId: string, feature: AiFeature) => boolean;

/** Until subscriptions exist every signed-in user gets every AI feature. */
const allowEveryone: AiEntitlementPolicy = () => true;

let policy: AiEntitlementPolicy = allowEveryone;

/**
 * Replaces the entitlement rule - the single place where subscriptions plug in.
 * Returns a function that restores the previous rule.
 */
export function setAiEntitlementPolicy(next: AiEntitlementPolicy): () => void {
  const previous = policy;
  policy = next;
  return () => {
    policy = previous;
  };
}

/** Whether the user is entitled to the feature, regardless of AI being configured. */
export function canUseAiFeature(userId: string, feature: AiFeature): boolean {
  return policy(userId, feature);
}

export function isAiConfigured(): boolean {
  return recipeAiConfigFromEnv() !== null;
}

/** Per feature: usable right now, i.e. AI is configured and the user is entitled to it. */
export function aiFeatureAccess(userId: string): Record<AiFeature, boolean> {
  const configured = isAiConfigured();
  return Object.fromEntries(
    AI_FEATURE_IDS.map((feature) => [feature, configured && canUseAiFeature(userId, feature)])
  ) as Record<AiFeature, boolean>;
}
