import { logger, reportError, type LogContext } from '../logging/index.js';
import { describeCause, fetchPage, ImportError, type FetchedPage } from './fetchPage.js';
import {
  analyzeRecipePage,
  assessDraft,
  noRecipeFound,
  type PageAnalysis,
  type RecipeDraft,
} from './extract.js';

export { ImportError } from './fetchPage.js';
export type { RecipeDraft } from './extract.js';

/**
 * Fallback for pages without a recognisable recipe structure (no JSON-LD, microdata or
 * recipe markup). Implementations receive the page and the analysis of why the
 * deterministic extractors failed, and return a draft or null.
 */
export type AiRecipeExtractor = {
  /** Identifies the provider/model in the logs. */
  name: string;
  extract(input: { html: string; url: string; analysis: PageAnalysis }): Promise<RecipeDraft | null>;
};

export type ImportOptions = {
  aiExtractor?: AiRecipeExtractor;
  /** Extra fields added to every import log entry. */
  context?: LogContext;
};

type Stage = 'fetch' | 'extract' | 'ai';

type AiAttempt = {
  extractor: string;
  outcome: 'succeeded' | 'returned_nothing' | 'failed';
  durationMs: number;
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

async function runAiExtractor(
  extractor: AiRecipeExtractor,
  page: FetchedPage,
  analysis: PageAnalysis
): Promise<{ draft: RecipeDraft | null; attempt: AiAttempt }> {
  const startedAt = performance.now();
  try {
    const draft = await extractor.extract({ html: page.html, url: page.url, analysis });
    const usable = hasContent(draft) ? { ...draft, sourceUrl: draft.sourceUrl || page.url } : null;
    return {
      draft: usable,
      attempt: {
        extractor: extractor.name,
        outcome: usable ? 'succeeded' : 'returned_nothing',
        durationMs: elapsed(startedAt),
      },
    };
  } catch (error) {
    // An AI outage must not turn into a 500: the import simply finds no recipe.
    return {
      draft: null,
      attempt: {
        extractor: extractor.name,
        outcome: 'failed',
        durationMs: elapsed(startedAt),
        error: describeCause(error),
      },
    };
  }
}

/**
 * Downloads a recipe page and converts it into a draft for the user to review.
 *
 * Structured data (schema.org JSON-LD or microdata) is tried first, then the page's
 * recipe markup, then - when configured - an AI extractor. Every outcome is logged
 * with enough detail to see why a page could not be imported.
 */
export async function importRecipeFromUrl(
  url: string,
  options: ImportOptions = {}
): Promise<RecipeDraft> {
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

    let draft = analysis.draft;
    if (!hasContent(draft) && options.aiExtractor) {
      stage = 'ai';
      const result = await runAiExtractor(options.aiExtractor, page, analysis);
      draft = result.draft;
      ai = result.attempt;
      logger.info('recipe_import.ai_fallback', {
        ...base,
        ai,
        fetch: fetchSummary(page),
        page: analysis.page,
        attempts: analysis.attempts,
      });
    }

    if (!hasContent(draft)) throw noRecipeFound();

    const method = ai?.outcome === 'succeeded' ? 'ai' : analysis.method;
    logger.info('recipe_import.succeeded', {
      ...base,
      method,
      structured: method === 'json-ld' || method === 'microdata',
      aiUsed: ai !== undefined,
      durationMs: elapsed(startedAt),
      fetch: fetchSummary(page),
      page: analysis.page,
      attempts: analysis.attempts,
      imageSource: method === 'ai' ? undefined : analysis.imageSource,
      ai,
      quality: assessDraft(draft),
    });
    return draft;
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

export function isImportError(error: unknown): error is ImportError {
  return error instanceof ImportError;
}
