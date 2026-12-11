import { logger, reportError, type LogContext } from '../logging/index.js';
import { AiProviderError } from '../recipeAi/errors.js';
import type { RecipeAiProvider } from '../recipeAi/provider.js';
import { analyzeRecipePage, pageImageUrl } from './extract.js';
import { fetchPage, ImportError } from './fetchPage.js';

/** An existing photo on the web that the user can pick as the recipe's picture. */
export type ImageCandidate = {
  imageUrl: string;
  /** The page the photo belongs to, so the user can see where it comes from. */
  pageUrl: string;
  pageTitle?: string;
  /** `source`: the page the recipe was imported from; `web`: found by the AI's web search. */
  origin: 'source' | 'web';
};

export type ImageSearchInput = {
  title: string;
  description?: string;
  ingredients?: string[];
  sourceUrl?: string;
};

export type ImageSearchResult = { candidates: ImageCandidate[]; aiUsed: boolean };

export const MAX_IMAGE_CANDIDATES = 6;
/** Pages fetched from the search results; each is a request to a third-party site. */
const MAX_SEARCHED_PAGES = 6;

type PageOutcome = { host?: string; origin: ImageCandidate['origin']; outcome: string; code?: string };

const elapsed = (since: number) => Math.round(performance.now() - since);

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

function imageSearchUnavailable(details?: Record<string, unknown>): ImportError {
  return new ImportError(
    'Photos cannot be searched right now. Please try again later.',
    503,
    'ai_unavailable',
    details
  );
}

/**
 * The photo a page itself presents for the dish: the recipe's structured photo, else its
 * social preview. Fetched through the same SSRF-guarded client as a link import.
 */
async function photoOfPage(url: string): Promise<{ imageUrl?: string; pageUrl: string; pageTitle?: string }> {
  const page = await fetchPage(url);
  const analysis = analyzeRecipePage(page.html, page.url);
  return {
    imageUrl: analysis.draft?.imageUrl ?? pageImageUrl(page.html, page.url),
    pageUrl: page.url,
    pageTitle: analysis.page.title,
  };
}

/**
 * Finds existing photos for a recipe that has none - nothing is generated. The recipe's
 * own source page is asked first (no AI), then, when a provider is given, the AI's web
 * search names pages about the dish and their photos are read from those pages. Model
 * text is never used as an address: every candidate comes from a page we fetched.
 *
 * Throws ImportError: `ai_unavailable` (503) when there is neither a source page nor a
 * working AI, `no_image_found` (422) when no page had a photo. Logged as
 * `recipe_image_search.succeeded` / `recipe_image_search.failed`.
 */
export async function findRecipeImages(
  input: ImageSearchInput,
  provider: RecipeAiProvider | null,
  context: LogContext = {}
): Promise<ImageSearchResult> {
  const startedAt = performance.now();
  const candidates: ImageCandidate[] = [];
  const pages: PageOutcome[] = [];
  let ai: Record<string, unknown> | undefined;

  const addCandidate = (candidate: ImageCandidate) => {
    if (candidates.length >= MAX_IMAGE_CANDIDATES) return false;
    if (candidates.some((existing) => existing.imageUrl === candidate.imageUrl)) return false;
    candidates.push(candidate);
    return true;
  };

  const tryPage = async (url: string, origin: ImageCandidate['origin'], title?: string) => {
    try {
      const photo = await photoOfPage(url);
      if (!photo.imageUrl) {
        pages.push({ host: hostOf(url), origin, outcome: 'no_photo' });
        return;
      }
      const added = addCandidate({
        imageUrl: photo.imageUrl,
        pageUrl: photo.pageUrl,
        pageTitle: photo.pageTitle || title,
        origin,
      });
      pages.push({ host: hostOf(url), origin, outcome: added ? 'photo' : 'duplicate' });
    } catch (error) {
      if (error instanceof ImportError) {
        pages.push({ host: hostOf(url), origin, outcome: 'failed', code: error.code });
        return;
      }
      // One broken page must not cost the user the photos found on the others.
      reportError(error, 'recipe_image_search.page_failed', { ...context, host: hostOf(url) });
      pages.push({ host: hostOf(url), origin, outcome: 'failed', code: 'unknown' });
    }
  };

  const base: LogContext = {
    ...context,
    titleLength: input.title.length,
    hasSourceUrl: Boolean(input.sourceUrl),
    provider: provider?.name,
  };

  try {
    if (!input.sourceUrl && !provider) throw imageSearchUnavailable({ reason: 'ai_not_configured' });

    if (input.sourceUrl) await tryPage(input.sourceUrl, 'source');

    let aiUsed = false;
    if (provider) {
      const aiStartedAt = performance.now();
      try {
        const result = await provider.findDishPages({
          title: input.title,
          description: input.description,
          ingredients: input.ingredients,
        });
        aiUsed = true;
        ai = {
          model: result.model,
          usage: result.usage,
          pagesFound: result.pages.length,
          durationMs: elapsed(aiStartedAt),
        };
        const sourceUrl = input.sourceUrl;
        const searched = result.pages
          .filter((page) => page.url !== sourceUrl)
          .slice(0, MAX_SEARCHED_PAGES);
        await Promise.all(searched.map((page) => tryPage(page.url, 'web', page.title)));
        // Parallel fetches finish in any order; keep the search's ranking.
        const rank = (url: string) => {
          const index = searched.findIndex((page) => page.url === url);
          return index === -1 ? Number.MAX_SAFE_INTEGER : index;
        };
        candidates.sort((a, b) =>
          a.origin === b.origin ? rank(a.pageUrl) - rank(b.pageUrl) : a.origin === 'source' ? -1 : 1
        );
      } catch (error) {
        if (!(error instanceof AiProviderError)) throw error;
        ai = { error: { code: error.code, message: error.message, ...error.details } };
        if (candidates.length === 0) throw imageSearchUnavailable({ ai: ai.error });
      }
    }

    if (candidates.length === 0) {
      throw new ImportError('No photo was found for this recipe', 422, 'no_image_found', {
        reason: 'no_photos_on_pages',
      });
    }

    logger.info('recipe_image_search.succeeded', {
      ...base,
      ai,
      pages,
      candidates: candidates.length,
      origins: candidates.map((candidate) => candidate.origin),
      durationMs: elapsed(startedAt),
    });
    return { candidates, aiUsed };
  } catch (error) {
    const failure: LogContext = { ...base, ai, pages, durationMs: elapsed(startedAt) };
    if (error instanceof ImportError) {
      logger.warn('recipe_image_search.failed', {
        ...failure,
        code: error.code,
        status: error.status,
        reason: error.message,
        details: error.details,
      });
    } else {
      reportError(error, 'recipe_image_search.failed', { ...failure, code: 'unknown' });
    }
    throw error;
  }
}
