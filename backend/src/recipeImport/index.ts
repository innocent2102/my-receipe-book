import { logger, reportError, type LogContext } from '../logging/index.js';
import { AiProviderError } from '../recipeAi/errors.js';
import type { AiRecipeExtractor } from './aiFallback.js';
import { fetchPage, ImportError, type FetchedPage } from './fetchPage.js';
import {
  analyzeRecipePage,
  assessDraft,
  noRecipeFound,
  type ExtractionMethod,
  type PageAnalysis,
  type RecipeDraft,
} from './extract.js';

export { ImportError } from './fetchPage.js';
export type { RecipeDraft } from './extract.js';
export { createAiRecipeExtractor, type AiExtraction, type AiRecipeExtractor } from './aiFallback.js';

export type ImportOptions = {
  aiExtractor?: AiRecipeExtractor;
  /** Extra fields added to every import log entry. */
  context?: LogContext;
};

export type ImportMethod = ExtractionMethod | 'ai';

export type ImportResult = {
  draft: RecipeDraft;
  method: ImportMethod;
  /** The model wrote (part of) this draft, so the user should check it carefully. */
  aiUsed: boolean;
};

/** Why the structured data was not good enough on its own. */
export type FallbackReason =
  | 'no_recipe_structure'
  | 'invalid_json_ld'
  | 'missing_ingredients'
  | 'missing_instructions';

type Stage = 'fetch' | 'extract' | 'ai';

type AiAttempt = {
  extractor: string;
  fallbackReason: FallbackReason;
  outcome: 'succeeded' | 'not_a_recipe' | 'returned_nothing' | 'rejected' | 'failed';
  durationMs: number;
  notRecipeReason?: string;
  details?: Record<string, unknown>;
  error?: Record<string, unknown>;
};

const elapsed = (since: number) => Math.round(performance.now() - since);

function hostOf(url: string): string | undefined {
  try {
    return new URL(url.trim()).hostname;
  } catch {
    return undefined;
  }
}

function hasContent(draft: RecipeDraft | null): draft is RecipeDraft {
  return Boolean(draft && (draft.ingredients.length > 0 || draft.instructions.length > 0));
}

function fetchSummary(page: FetchedPage | undefined) {
  if (!page) return undefined;
  const { url, status, contentType, redirects, bytes } = page;
  return { finalUrl: url, status, contentType, redirects, bytes };
}

/**
 * Decides whether the structured result needs the AI. Missing optional fields (times,
 * servings, photo) never do - only a missing recipe, ingredients or steps.
 */
export function fallbackReasonFor(analysis: PageAnalysis): FallbackReason | undefined {
  const { draft, page } = analysis;
  if (!draft) return page.invalidJsonLdBlocks > 0 ? 'invalid_json_ld' : 'no_recipe_structure';
  if (draft.ingredients.length === 0) return 'missing_ingredients';
  if (draft.instructions.length === 0) return 'missing_instructions';
  return undefined;
}

/**
 * Structured data is what the site published, so it wins wherever it exists; the model
 * only fills in what was missing (typically the ingredients or the steps).
 */
export function mergeDrafts(structured: RecipeDraft | null, ai: RecipeDraft): RecipeDraft {
  if (!structured) return ai;
  return {
    ...ai,
    title: structured.title || ai.title,
    description: structured.description ?? ai.description,
    ingredients: structured.ingredients.length > 0 ? structured.ingredients : ai.ingredients,
    instructions: structured.instructions.length > 0 ? structured.instructions : ai.instructions,
    prepTime: structured.prepTime ?? ai.prepTime,
    cookTime: structured.cookTime ?? ai.cookTime,
    servings: structured.servings ?? ai.servings,
    tags: structured.tags ?? ai.tags,
    videoUrl: structured.videoUrl ?? ai.videoUrl,
    imageUrl: structured.imageUrl ?? ai.imageUrl,
    sourceUrl: structured.sourceUrl || ai.sourceUrl,
  };
}

function aiUnavailable(): ImportError {
  return new ImportError(
    'The recipe could not be read automatically right now. Please try again later.',
    503,
    'ai_unavailable'
  );
}

type AiRun = { draft: RecipeDraft | null; attempt: AiAttempt; error?: ImportError };

async function runAiExtractor(
  extractor: AiRecipeExtractor,
  fallbackReason: FallbackReason,
  page: FetchedPage,
  analysis: PageAnalysis
): Promise<AiRun> {
  const startedAt = performance.now();
  const attempt = (fields: Omit<AiAttempt, 'extractor' | 'fallbackReason' | 'durationMs'>): AiAttempt => ({
    extractor: extractor.name,
    fallbackReason,
    durationMs: elapsed(startedAt),
    ...fields,
  });

  try {
    const result = await extractor.extract({ html: page.html, url: page.url, analysis });
    if (result.notRecipeReason !== undefined && !hasContent(result.draft)) {
      return {
        draft: null,
        attempt: attempt({ outcome: 'not_a_recipe', notRecipeReason: result.notRecipeReason, details: result.details }),
        error: noRecipeFound({ reason: 'ai_not_a_recipe', notRecipeReason: result.notRecipeReason }),
      };
    }
    if (!hasContent(result.draft)) {
      return {
        draft: null,
        attempt: attempt({ outcome: 'returned_nothing', details: result.details }),
        error: noRecipeFound({ reason: 'ai_returned_nothing' }),
      };
    }
    return {
      draft: { ...result.draft, sourceUrl: result.draft.sourceUrl || page.url },
      attempt: attempt({ outcome: 'succeeded', details: result.details }),
    };
  } catch (error) {
    // A definite answer about the page, e.g. it has no content or needs JavaScript.
    if (error instanceof ImportError) {
      return {
        draft: null,
        attempt: attempt({ outcome: 'rejected', error: { code: error.code, ...error.details } }),
        error,
      };
    }
    // Outage, quota, timeout or unusable answer: the import degrades, it does not crash.
    if (error instanceof AiProviderError) {
      return {
        draft: null,
        attempt: attempt({
          outcome: 'failed',
          error: { code: error.code, message: error.message, ...error.details },
        }),
        error: aiUnavailable(),
      };
    }
    // Anything else is a bug in our code: let it surface instead of hiding it.
    throw error;
  }
}

/**
 * Downloads a recipe page and converts it into a draft for the user to review.
 *
 * Structured data (schema.org JSON-LD or microdata) is tried first, then the page's
 * recipe markup. When those find no recipe, or one without ingredients or steps, the
 * AI extractor (when configured) reads the page. Network failures and our own bugs are
 * never handed to the AI. Every outcome is logged with enough detail to see why a page
 * could not be imported and whether AI was used.
 */
export async function importRecipe(url: string, options: ImportOptions = {}): Promise<ImportResult> {
  const startedAt = performance.now();
  const base: LogContext = { ...options.context, url, host: hostOf(url) };
  let stage: Stage = 'fetch';
  let page: FetchedPage | undefined;
  let analysis: PageAnalysis | undefined;
  let ai: AiAttempt | undefined;

  try {
    page = await fetchPage(url);
    stage = 'extract';
    analysis = analyzeRecipePage(page.html, page.url);

    const structured = analysis.draft;
    let draft: RecipeDraft | null = structured;
    let method: ImportMethod | undefined = analysis.method;
    const fallbackReason = fallbackReasonFor(analysis);

    if (fallbackReason && options.aiExtractor) {
      stage = 'ai';
      const run = await runAiExtractor(options.aiExtractor, fallbackReason, page, analysis);
      ai = run.attempt;
      logger.info('recipe_import.ai_fallback', {
        ...base,
        ai,
        fetch: fetchSummary(page),
        page: analysis.page,
        attempts: analysis.attempts,
      });

      if (run.draft) {
        // Only data the site published (JSON-LD/microdata) beats the model; heuristic guesses do not.
        draft =
          analysis.method === 'markup'
            ? { ...run.draft, imageUrl: run.draft.imageUrl ?? structured?.imageUrl }
            : mergeDrafts(structured, run.draft);
        method = 'ai';
      } else if (
        !hasContent(structured) ||
        // The markup heuristics only guessed; the site never claimed a recipe and the AI says it is none.
        (ai.outcome === 'not_a_recipe' && analysis.method === 'markup')
      ) {
        // Nothing to fall back to: report what the AI step found.
        throw run.error ?? noRecipeFound();
      }
    }

    if (!hasContent(draft) || !method) throw noRecipeFound({ reason: fallbackReason });

    const aiUsed = method === 'ai';
    logger.info('recipe_import.succeeded', {
      ...base,
      method,
      structured: analysis.method === 'json-ld' || analysis.method === 'microdata',
      aiUsed,
      fallbackReason,
      durationMs: elapsed(startedAt),
      fetch: fetchSummary(page),
      page: analysis.page,
      attempts: analysis.attempts,
      imageSource: analysis.imageSource,
      ai,
      quality: assessDraft(draft),
    });
    return { draft, method, aiUsed };
  } catch (error) {
    const failure: LogContext = {
      ...base,
      stage,
      durationMs: elapsed(startedAt),
      fetch: fetchSummary(page),
      page: analysis?.page,
      attempts: analysis?.attempts,
      ai,
    };

    if (error instanceof ImportError) {
      logger.warn('recipe_import.failed', {
        ...failure,
        code: error.code,
        status: error.status,
        reason: error.message,
        details: error.details,
      });
    } else {
      reportError(error, 'recipe_import.failed', { ...failure, code: 'unknown' });
    }
    throw error;
  }
}

/** Convenience wrapper when only the draft matters. */
export async function importRecipeFromUrl(
  url: string,
  options: ImportOptions = {}
): Promise<RecipeDraft> {
  return (await importRecipe(url, options)).draft;
}

export function isImportError(error: unknown): error is ImportError {
  return error instanceof ImportError;
}
