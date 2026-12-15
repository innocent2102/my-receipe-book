import type { AiCalorieEstimate } from './calorieSchema.js';
import type { AiRecipe } from './recipeSchema.js';

/** An image sent to the model, e.g. a photo of a cookbook page. */
export type AiImage = {
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  data: Buffer;
};

/**
 * What the model should read. Web pages are reduced to their readable text before
 * they get here; photos (cookbook pages) are sent as images.
 */
export type RecipeAiRequest =
  | { source: 'web-page'; url: string; content: string }
  /** The title, channel and description of a video; the video itself is never sent. */
  | { source: 'video-description'; url: string; content: string }
  | { source: 'photo'; images: AiImage[]; hint?: string };

export type RecipeAiResult = {
  recipe: AiRecipe;
  /** The model that answered, as reported by the provider. */
  model: string;
  usage?: { inputTokens: number; outputTokens: number };
};

/** The dish a photo is wanted for; everything here comes from the user's recipe. */
export type DishSearchRequest = {
  title: string;
  description?: string;
  ingredients?: string[];
};

export type DishSearchResult = {
  /**
   * Web pages the provider's search tool returned for the dish, best first. They come
   * from the search results, never from text the model wrote, so they really exist.
   */
  pages: { url: string; title?: string }[];
  model: string;
  usage?: { inputTokens: number; outputTokens: number };
};

/**
 * A recipe whose calories should be estimated; everything here comes from the user's
 * recipe. Ingredients are lines such as "200 g flour".
 */
export type CalorieEstimateRequest = {
  title: string;
  servings?: number;
  ingredients: string[];
};

export type CalorieEstimateResult = {
  estimate: AiCalorieEstimate;
  model: string;
  usage?: { inputTokens: number; outputTokens: number };
};

/**
 * The only thing the import pipeline knows about AI. Switching vendors means adding
 * another implementation of this interface; nothing else changes.
 */
export type RecipeAiProvider = {
  /** Provider and model, for the logs - e.g. "openai:gpt-6-luna". */
  name: string;
  extractRecipe(request: RecipeAiRequest): Promise<RecipeAiResult>;
  /** Searches the web for pages that show a photo of the dish. */
  findDishPages(request: DishSearchRequest): Promise<DishSearchResult>;
  /** Estimates the calories of a recipe from its ingredients. */
  estimateCalories(request: CalorieEstimateRequest): Promise<CalorieEstimateResult>;
};
