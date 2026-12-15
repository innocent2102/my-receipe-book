import type { RecipeAiProvider } from '../recipeAi/provider.js';
import {
  draftFromAiRecipe,
  pageImageUrl,
  pageSiteName,
  type PageAnalysis,
  type RecipeDraft,
} from './extract.js';
import { ImportError } from './fetchPage.js';
import { extractPageContent, type PageContent } from './pageContent.js';

/** What an AI extractor reports back to the import pipeline. */
export type AiExtraction = {
  /** Null when the model found no recipe (see notRecipeReason) or returned no content. */
  draft: RecipeDraft | null;
  notRecipeReason?: string;
  /** Model, token usage and content size, for the import logs. */
  details?: Record<string, unknown>;
};

/**
 * Fallback for pages whose structured data is missing, broken or incomplete. It receives
 * the page and the analysis of why the deterministic extractors fell short.
 *
 * Throwing an ImportError reports a definite answer (e.g. the page has no content);
 * throwing an AiProviderError means the model could not be used right now.
 */
export type AiRecipeExtractor = {
  /** Identifies the provider/model in the logs. */
  name: string;
  extract(input: { html: string; url: string; analysis: PageAnalysis }): Promise<AiExtraction>;
};

/** Below this there is nothing a model could read a recipe from. */
const MIN_CONTENT = 150;

function partialStructuredData(draft: RecipeDraft | null): string | undefined {
  if (!draft) return undefined;
  const lines = [
    draft.ingredients.length > 0 &&
      `Ingredients: ${draft.ingredients.map((item) => item.name).join('; ')}`,
    draft.instructions.length > 0 && `Steps: ${draft.instructions.join(' | ')}`,
  ].filter((line): line is string => Boolean(line));
  return [`Title: ${draft.title}`, ...lines].join('\n');
}

/** The text the model reads: page facts first, then the readable content. */
export function buildPagePrompt(content: PageContent, analysis: PageAnalysis): string {
  const sections = [
    content.title && `Page title: ${content.title}`,
    content.description && `Page description: ${content.description}`,
  ];
  const partial = partialStructuredData(analysis.draft);
  if (partial) {
    sections.push(`Incomplete structured recipe data published by the page:\n${partial}`);
  }
  for (const block of content.brokenJsonLd) {
    sections.push(`Malformed JSON-LD recipe data published by the page:\n${block}`);
  }
  sections.push(`Page text:\n${content.text}`);
  return sections.filter((section): section is string => Boolean(section)).join('\n\n');
}

/**
 * Reads the page with Mozilla Readability and asks the model for the recipe. Only the
 * readable text is sent, never the raw HTML. The photo comes from the page's own
 * og:image - a model is never asked for URLs.
 */
export function createAiRecipeExtractor(provider: RecipeAiProvider): AiRecipeExtractor {
  return {
    name: provider.name,
    async extract({ html, url, analysis }) {
      const content = extractPageContent(html, url);
      const contentDetails = {
        contentSource: content.source,
        contentChars: content.text.length,
        truncated: content.truncated,
        brokenJsonLdBlocks: content.brokenJsonLd.length,
      };

      if (content.text.length < MIN_CONTENT && content.brokenJsonLd.length === 0) {
        if (content.likelyClientRendered) {
          throw new ImportError(
            'That page loads its recipe with JavaScript, which the importer cannot read yet',
            422,
            'client_rendered',
            contentDetails
          );
        }
        throw new ImportError('No recipe was found on that page', 422, 'no_recipe_found', {
          ...contentDetails,
          reason: 'too_little_content',
        });
      }

      const result = await provider.extractRecipe({
        source: 'web-page',
        url,
        content: buildPagePrompt(content, analysis),
      });
      const details = { ...contentDetails, model: result.model, usage: result.usage };

      if (!result.recipe.isRecipe) {
        return {
          draft: null,
          notRecipeReason: result.recipe.notRecipeReason ?? 'not_a_recipe',
          details,
        };
      }
      return {
        draft: draftFromAiRecipe(result.recipe, url, pageImageUrl(html, url), pageSiteName(html)),
        details,
      };
    },
  };
}
