export { AiProviderError, type AiProviderErrorCode } from './errors.js';
export { createOpenAiProvider, type OpenAiProviderOptions } from './openaiProvider.js';
export type {
  AiImage,
  CalorieEstimateRequest,
  CalorieEstimateResult,
  DishSearchRequest,
  DishSearchResult,
  RecipeAiProvider,
  RecipeAiRequest,
  RecipeAiResult,
} from './provider.js';
export { AI_RECIPE_JSON_SCHEMA, parseAiRecipe, type AiRecipe } from './recipeSchema.js';
export {
  AI_CALORIE_JSON_SCHEMA,
  MAX_RECIPE_CALORIES,
  parseAiCalorieEstimate,
  type AiCalorieEstimate,
} from './calorieSchema.js';

/** Cheapest current OpenAI model; override with OPENAI_MODEL. */
export const DEFAULT_OPENAI_MODEL = 'gpt-6-luna';
const DEFAULT_TIMEOUT_MS = 45_000;

export type RecipeAiConfig = { apiKey: string; model: string; timeoutMs: number };

/**
 * Reads the AI settings. AI is off unless OPENAI_API_KEY is set, and can be switched
 * off explicitly with RECIPE_IMPORT_AI=off (e.g. to stop spending during an incident).
 */
export function recipeAiConfigFromEnv(env: NodeJS.ProcessEnv = process.env): RecipeAiConfig | null {
  if (env.RECIPE_IMPORT_AI?.trim().toLowerCase() === 'off') return null;
  const apiKey = env.OPENAI_API_KEY?.trim();
  if (!apiKey) return null;

  const timeout = Number(env.OPENAI_TIMEOUT_MS);
  return {
    apiKey,
    model: env.OPENAI_MODEL?.trim() || DEFAULT_OPENAI_MODEL,
    timeoutMs: Number.isInteger(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT_MS,
  };
}
