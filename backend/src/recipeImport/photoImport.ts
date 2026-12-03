import { logger, reportError, type LogContext } from '../logging/index.js';
import { AiProviderError } from '../recipeAi/errors.js';
import type { AiImage, RecipeAiProvider } from '../recipeAi/provider.js';
import { assessDraft, draftFromAiRecipe, noRecipeFound, type RecipeDraft } from './extract.js';
import { ImportError } from './fetchPage.js';

/** A photo has no web address, so its draft has no source link. */
export type PhotoRecipeDraft = Omit<RecipeDraft, 'sourceUrl'>;

const elapsed = (since: number) => Math.round(performance.now() - since);

function photoUnavailable(details?: Record<string, unknown>): ImportError {
  return new ImportError(
    'The photo could not be read right now. Please try again later.',
    503,
    'ai_unavailable',
    details
  );
}

/**
 * Asks the AI to read a photo of a printed recipe (e.g. a cookbook page) and turns the
 * answer into a draft through the same parsers as a link import. Nothing is saved; the
 * photo itself is neither stored nor used as the recipe's picture.
 *
 * Throws ImportError: `ai_unavailable` (503) when no AI is configured or the model call
 * fails, `no_recipe_found` (422) when the photo holds no readable recipe. Every outcome
 * is logged as `recipe_photo_import.succeeded` / `recipe_photo_import.failed`.
 */
export async function importRecipeFromPhoto(
  image: AiImage,
  provider: RecipeAiProvider | null,
  context: LogContext = {}
): Promise<PhotoRecipeDraft> {
  const startedAt = performance.now();
  const base: LogContext = {
    ...context,
    photo: { mimeType: image.mimeType, bytes: image.data.length },
    provider: provider?.name,
  };
  let ai: Record<string, unknown> | undefined;

  try {
    if (!provider) throw photoUnavailable({ reason: 'ai_not_configured' });

    let result;
    try {
      result = await provider.extractRecipe({ source: 'photo', images: [image] });
    } catch (error) {
      if (error instanceof AiProviderError) {
        throw photoUnavailable({ ai: { code: error.code, message: error.message, ...error.details } });
      }
      throw error;
    }
    ai = { model: result.model, usage: result.usage };

    if (!result.recipe.isRecipe) {
      throw noRecipeFound({
        reason: 'ai_not_a_recipe',
        notRecipeReason: result.recipe.notRecipeReason ?? 'not_a_recipe',
      });
    }
    // Without a web address the draft's source link stays empty.
    const draft = draftFromAiRecipe(result.recipe, '');
    if (!draft) throw noRecipeFound({ reason: 'ai_returned_nothing' });

    const { sourceUrl: _noSource, ...photoDraft } = draft;
    logger.info('recipe_photo_import.succeeded', {
      ...base,
      ai,
      durationMs: elapsed(startedAt),
      quality: assessDraft(draft),
    });
    return photoDraft;
  } catch (error) {
    const failure: LogContext = { ...base, ai, durationMs: elapsed(startedAt) };
    if (error instanceof ImportError) {
      logger.warn('recipe_photo_import.failed', {
        ...failure,
        code: error.code,
        status: error.status,
        reason: error.message,
        details: error.details,
      });
    } else {
      reportError(error, 'recipe_photo_import.failed', { ...failure, code: 'unknown' });
    }
    throw error;
  }
}
