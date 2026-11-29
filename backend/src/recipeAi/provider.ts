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
  | { source: 'photo'; images: AiImage[]; hint?: string };

export type RecipeAiResult = {
  recipe: AiRecipe;
  /** The model that answered, as reported by the provider. */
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
};
