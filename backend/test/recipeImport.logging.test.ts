import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

vi.mock('dns/promises', () => {
  const lookup = vi.fn();
  return { lookup, default: { lookup } };
});
vi.mock('@sentry/node', () => ({ captureException: vi.fn() }));

import { lookup } from 'dns/promises';
import * as Sentry from '@sentry/node';
import { logger } from '../src/logging/index.js';
import { AiProviderError } from '../src/recipeAi/errors.js';
import {
  type AiRecipeExtractor,
  ImportError,
  importRecipe,
  importRecipeFromUrl,
} from '../src/recipeImport/index.js';

let fetchMock: MockInstance<typeof fetch>;
let info: MockInstance;
let warn: MockInstance;
let error: MockInstance;

const page = (body: string, head = '') =>
  new Response(`<html lang="pl"><head><title>My blog</title>${head}</head><body>${body}</body></html>`, {
    headers: { 'content-type': 'text/html' },
  });

const recipeJsonLd = `<script type="application/ld+json">${JSON.stringify({
  '@context': 'https://schema.org',
  '@graph': [
    { '@type': 'WebSite', name: 'Blog' },
    { '@type': 'Recipe', name: 'Toast', recipeIngredient: ['2 slices bread', 'salt to taste'], recipeInstructions: 'Toast it.' },
  ],
})}</script>`;

const aiDraft = {
  title: 'Soup',
  ingredients: [{ name: 'water', amount: 1, unit: 'l' }],
  instructions: ['Boil'],
  sourceUrl: '',
};

function ai(extract: AiRecipeExtractor['extract']): AiRecipeExtractor {
  return { name: 'test-model', extract: vi.fn(extract) };
}

/** The context of the single call made with `event`. */
function entry(spy: MockInstance, event: string): Record<string, any> {
  const calls = spy.mock.calls.filter(([message]) => message === event);
  expect(calls).toHaveLength(1);
  return calls[0][1] as Record<string, any>;
}

async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (e) {
    return e;
  }
  throw new Error('Expected a rejection');
}

beforeEach(() => {
  vi.mocked(lookup as unknown as () => Promise<unknown>).mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
  fetchMock = vi.spyOn(globalThis, 'fetch');
  info = vi.spyOn(logger, 'info');
  warn = vi.spyOn(logger, 'warn');
  error = vi.spyOn(logger, 'error');
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(Sentry.captureException).mockClear();
});

describe('recipe_import.succeeded', () => {
  it('records how the recipe was found and how complete it is', async () => {
    fetchMock.mockResolvedValue(page(recipeJsonLd, '<meta property="og:image" content="/og.jpg">'));

    await importRecipeFromUrl('https://blog.example/toast', { context: { requestId: 'r1' } });

    const log = entry(info, 'recipe_import.succeeded');
    expect(log).toMatchObject({
      requestId: 'r1',
      url: 'https://blog.example/toast',
      host: 'blog.example',
      method: 'json-ld',
      structured: true,
      aiUsed: false,
      imageSource: 'open-graph',
      fetch: { finalUrl: 'https://blog.example/toast', status: 200, contentType: 'text/html', redirects: 0 },
      page: { title: 'My blog', lang: 'pl', jsonLdBlocks: 1, invalidJsonLdBlocks: 0, hasOpenGraphImage: true },
      attempts: [{ method: 'json-ld', outcome: 'succeeded' }],
      quality: {
        ingredientCount: 2,
        instructionCount: 1,
        ingredientsWithoutQuantity: 1,
        ingredientsWithoutQuantitySample: ['salt to taste'],
        missingFields: ['description', 'time', 'servings', 'tags'],
      },
    });
    expect(log.page.schemaTypes).toEqual(['WebSite', 'Recipe']);
    expect(log.durationMs).toBeGreaterThanOrEqual(0);
    expect(log.ai).toBeUndefined();
    expect(warn).not.toHaveBeenCalled();
  });

  it('never calls the AI extractor when structured data is enough', async () => {
    fetchMock.mockResolvedValue(page(recipeJsonLd));
    const extractor = ai(async () => ({ draft: aiDraft }));

    await importRecipeFromUrl('https://blog.example/toast', { aiExtractor: extractor });

    expect(extractor.extract).not.toHaveBeenCalled();
    expect(info.mock.calls.map(([message]) => message)).toEqual(['recipe_import.succeeded']);
  });
});

describe('recipe_import.failed', () => {
  it('explains why every extractor rejected a page without a recipe', async () => {
    fetchMock.mockResolvedValue(
      page('<p>Just a story</p>', `<script type="application/ld+json">{"@type":"Article","name":"Story"}</script>
        <script type="application/ld+json">{broken</script>`)
    );

    const failure = await rejection(importRecipeFromUrl('https://blog.example/story'));

    expect(failure).toMatchObject({ code: 'no_recipe_found' });
    expect(entry(warn, 'recipe_import.failed')).toMatchObject({
      stage: 'extract',
      code: 'no_recipe_found',
      status: 422,
      reason: 'No recipe was found on that page',
      host: 'blog.example',
      page: { title: 'My blog', jsonLdBlocks: 2, invalidJsonLdBlocks: 1, schemaTypes: ['Article'] },
      attempts: [
        { method: 'json-ld', outcome: 'rejected', reason: 'no_recipe_node', details: { blocks: 1 } },
        { method: 'microdata', outcome: 'rejected', reason: 'no_recipe_scope' },
        { method: 'markup', outcome: 'rejected', reason: 'no_recipe_markup' },
      ],
    });
    expect(info).not.toHaveBeenCalled();
  });

  it('reports a refused download as an access failure and never asks the AI', async () => {
    fetchMock.mockResolvedValue(new Response('denied', { status: 403 }));
    const extractor = ai(async () => ({ draft: aiDraft }));

    await rejection(importRecipeFromUrl('https://blog.example/locked', { aiExtractor: extractor }));

    const log = entry(warn, 'recipe_import.failed');
    expect(log).toMatchObject({
      stage: 'fetch',
      code: 'access_denied',
      status: 502,
      details: { httpStatus: 403, reason: 'access_denied', url: 'https://blog.example/locked' },
    });
    expect(log.page).toBeUndefined();
    expect(extractor.extract).not.toHaveBeenCalled();
  });

  it('logs invalid links without a host', async () => {
    await rejection(importRecipeFromUrl('not a link'));
    expect(entry(warn, 'recipe_import.failed')).toMatchObject({ code: 'invalid_url', host: undefined });
  });

  it('reports unexpected errors to error monitoring and rethrows them', async () => {
    const broken = new ReadableStream({
      pull(controller) {
        controller.error(new Error('stream broke'));
      },
    });
    fetchMock.mockResolvedValue(new Response(broken, { headers: { 'content-type': 'text/html' } }));

    const failure = await rejection(importRecipeFromUrl('https://blog.example/'));

    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(ImportError);
    expect(entry(error, 'recipe_import.failed')).toMatchObject({ stage: 'fetch', code: 'unknown', err: failure });
    expect(Sentry.captureException).toHaveBeenCalledWith(failure, expect.anything());
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('AI fallback', () => {
  const plainPage = () => page('<p>Boil water. Add salt.</p>');

  it('logs the unstructured page and uses the AI draft', async () => {
    fetchMock.mockResolvedValue(plainPage());
    const extractor = ai(async () => ({ draft: aiDraft, details: { model: 'm1', usage: { inputTokens: 10, outputTokens: 5 } } }));

    const result = await importRecipe('https://blog.example/soup', { aiExtractor: extractor });

    expect(result).toMatchObject({ method: 'ai', aiUsed: true });
    expect(result.draft).toMatchObject({ title: 'Soup', sourceUrl: 'https://blog.example/soup' });
    expect(extractor.extract).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://blog.example/soup', html: expect.stringContaining('Boil water') })
    );

    const fallback = entry(info, 'recipe_import.ai_fallback');
    expect(fallback).toMatchObject({
      host: 'blog.example',
      ai: {
        extractor: 'test-model',
        fallbackReason: 'no_recipe_structure',
        outcome: 'succeeded',
        details: { model: 'm1', usage: { inputTokens: 10, outputTokens: 5 } },
      },
      page: { jsonLdBlocks: 0, schemaTypes: [] },
      attempts: [
        { method: 'json-ld', reason: 'no_json_ld' },
        { method: 'microdata', reason: 'no_recipe_scope' },
        { method: 'markup', reason: 'no_recipe_markup' },
      ],
    });
    expect(entry(info, 'recipe_import.succeeded')).toMatchObject({
      method: 'ai',
      structured: false,
      aiUsed: true,
      fallbackReason: 'no_recipe_structure',
      quality: { ingredientCount: 1, instructionCount: 1 },
    });
  });

  it('uses the AI when the JSON-LD is invalid', async () => {
    fetchMock.mockResolvedValue(page('<p>Soup</p>', '<script type="application/ld+json">{"@type":"Recipe",</script>'));
    const extractor = ai(async () => ({ draft: aiDraft }));

    await importRecipeFromUrl('https://blog.example/soup', { aiExtractor: extractor });

    expect(entry(info, 'recipe_import.ai_fallback').ai.fallbackReason).toBe('invalid_json_ld');
  });

  it.each([
    ['missing_instructions', { recipeIngredient: ['1 l water'] }, { ingredients: [{ name: 'water', amount: 1, unit: 'l' }] }],
    ['missing_ingredients', { recipeInstructions: 'Boil.' }, { instructions: ['Boil.'] }],
  ])('fills in %s and keeps the published data', async (reason, fields, kept) => {
    const jsonLd = `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe',
      name: 'Published title',
      prepTime: 'PT5M',
      image: 'https://blog.example/photo.jpg',
      ...fields,
    })}</script>`;
    fetchMock.mockResolvedValue(page('', jsonLd));
    const extractor = ai(async () => ({
      draft: {
        title: 'AI title',
        ingredients: [{ name: 'salt', amount: 0, unit: '' }],
        instructions: ['Stir'],
        prepTime: 99,
        cookTime: 20,
        sourceUrl: 'https://blog.example/soup',
      },
    }));

    const { draft, method } = await importRecipe('https://blog.example/soup', { aiExtractor: extractor });

    expect(method).toBe('ai');
    expect(draft).toMatchObject({
      title: 'Published title',
      prepTime: 5,
      cookTime: 20,
      imageUrl: 'https://blog.example/photo.jpg',
      ...kept,
    });
    expect(entry(info, 'recipe_import.ai_fallback').ai.fallbackReason).toBe(reason);
  });

  it('keeps the incomplete structured draft when the AI is unavailable', async () => {
    fetchMock.mockResolvedValue(
      page('', `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', name: 'Soup', recipeIngredient: ['1 l water'] })}</script>`)
    );

    const result = await importRecipe('https://blog.example/soup', {
      aiExtractor: ai(async () => {
        throw new AiProviderError('rate_limited', 'Too many requests', { status: 429 });
      }),
    });

    expect(result).toMatchObject({ method: 'json-ld', aiUsed: false, draft: { title: 'Soup', instructions: [] } });
    expect(entry(info, 'recipe_import.succeeded')).toMatchObject({
      aiUsed: false,
      fallbackReason: 'missing_instructions',
      ai: { outcome: 'failed', error: { code: 'rate_limited', status: 429 } },
    });
  });

  describe('on user request', () => {
    const published = (fields: object) =>
      page('<p>Boil water. Add salt.</p>', `<script type="application/ld+json">${JSON.stringify({ '@type': 'Recipe', ...fields })}</script>`);

    it('runs the AI on a complete recipe, replaces the regular draft and logs both', async () => {
      fetchMock.mockResolvedValue(
        published({ name: 'Toast', recipeIngredient: ['bread'], recipeInstructions: 'Toast it.', image: 'https://blog.example/p.jpg' })
      );
      const extractor = ai(async () => ({ draft: aiDraft, details: { model: 'm1' } }));

      const result = await importRecipe('https://blog.example/toast', { aiExtractor: extractor, forceAi: true });

      expect(result).toMatchObject({ method: 'ai', aiUsed: true });
      expect(result.draft).toMatchObject({ title: 'Soup', instructions: ['Boil'], imageUrl: 'https://blog.example/p.jpg' });
      // The model reads the page fresh, without the draft the user rejected.
      expect(vi.mocked(extractor.extract).mock.calls[0][0].analysis.draft).toBeNull();

      const regular = { method: 'json-ld', quality: { ingredientCount: 1, instructionCount: 1 } };
      expect(entry(info, 'recipe_import.ai_fallback')).toMatchObject({
        aiRequested: true,
        ai: { fallbackReason: 'user_requested', outcome: 'succeeded', details: { model: 'm1' } },
        regular,
      });
      expect(entry(info, 'recipe_import.succeeded')).toMatchObject({
        aiRequested: true,
        method: 'ai',
        fallbackReason: 'user_requested',
        regular,
      });
    });

    it('fails instead of returning the regular draft when the AI cannot help', async () => {
      fetchMock.mockResolvedValue(published({ name: 'Toast', recipeIngredient: ['bread'], recipeInstructions: 'Toast it.' }));

      const failure = await rejection(
        importRecipe('https://blog.example/toast', {
          forceAi: true,
          aiExtractor: ai(async () => {
            throw new AiProviderError('timeout', 'slow');
          }),
        })
      );

      expect(failure).toMatchObject({ status: 503, code: 'ai_unavailable' });
      expect(entry(warn, 'recipe_import.failed')).toMatchObject({
        aiRequested: true,
        stage: 'ai',
        ai: { fallbackReason: 'user_requested', outcome: 'failed', error: { code: 'timeout' } },
        regular: { method: 'json-ld' },
      });
    });

    it('logs a request when no AI is configured', async () => {
      fetchMock.mockResolvedValue(published({ name: 'Toast', recipeIngredient: ['bread'], recipeInstructions: 'Toast it.' }));

      const failure = await rejection(importRecipe('https://blog.example/toast', { forceAi: true }));

      expect(failure).toMatchObject({ status: 503, code: 'ai_unavailable' });
      expect(entry(warn, 'recipe_import.failed')).toMatchObject({
        aiRequested: true,
        stage: 'ai',
        details: { reason: 'ai_not_configured' },
      });
    });
  });

  it('does not call the AI for missing optional fields', async () => {
    fetchMock.mockResolvedValue(page(recipeJsonLd));
    const extractor = ai(async () => ({ draft: aiDraft }));

    const result = await importRecipe('https://blog.example/toast', { aiExtractor: extractor });

    expect(result).toMatchObject({ method: 'json-ld', aiUsed: false });
    expect(extractor.extract).not.toHaveBeenCalled();
  });

  it.each([
    ['returns nothing', async () => ({ draft: null })],
    ['returns an empty draft', async () => ({ draft: { ...aiDraft, ingredients: [], instructions: [] } })],
  ])('fails with no_recipe_found when the AI %s', async (_label, extract) => {
    fetchMock.mockResolvedValue(plainPage());

    const failure = await rejection(
      importRecipeFromUrl('https://blog.example/soup', { aiExtractor: ai(extract) })
    );

    expect(failure).toMatchObject({ code: 'no_recipe_found' });
    expect(entry(info, 'recipe_import.ai_fallback').ai.outcome).toBe('returned_nothing');
    expect(entry(warn, 'recipe_import.failed')).toMatchObject({
      stage: 'ai',
      ai: { extractor: 'test-model', outcome: 'returned_nothing' },
    });
  });

  it('returns a validation error when the AI says the page has no recipe', async () => {
    fetchMock.mockResolvedValue(plainPage());

    const failure = await rejection(
      importRecipeFromUrl('https://blog.example/news', {
        aiExtractor: ai(async () => ({ draft: null, notRecipeReason: 'A news article' })),
      })
    );

    expect(failure).toMatchObject({ status: 422, code: 'no_recipe_found' });
    expect(entry(warn, 'recipe_import.failed')).toMatchObject({
      stage: 'ai',
      details: { reason: 'ai_not_a_recipe', notRecipeReason: 'A news article' },
      ai: { outcome: 'not_a_recipe', notRecipeReason: 'A news article' },
    });
  });

  it('replaces a guessed markup draft with the AI draft instead of merging it', async () => {
    fetchMock.mockResolvedValue(
      page('<h1>Cookbook:Pancakes</h1><ul class="ingredients-list"><li>Ingredients</li></ul>')
    );
    const extractor = ai(async () => ({ draft: { ...aiDraft, title: 'Pancakes' } }));

    const { draft, method } = await importRecipe('https://wiki.example/pancakes', { aiExtractor: extractor });

    expect(method).toBe('ai');
    expect(draft).toMatchObject({
      title: 'Pancakes',
      ingredients: aiDraft.ingredients,
      instructions: aiDraft.instructions,
    });
  });

  it('drops a guessed markup draft when the AI says the page is not a recipe', async () => {
    fetchMock.mockResolvedValue(
      page('<h1>Soup</h1><ul class="ingredients-list"><li>Liquid</li><li>Vegetables</li></ul>')
    );

    const failure = await rejection(
      importRecipeFromUrl('https://wiki.example/soup', {
        aiExtractor: ai(async () => ({ draft: null, notRecipeReason: 'An encyclopedia article' })),
      })
    );

    expect(failure).toMatchObject({ status: 422, code: 'no_recipe_found' });
    expect(entry(info, 'recipe_import.ai_fallback').ai).toMatchObject({
      fallbackReason: 'missing_instructions',
      outcome: 'not_a_recipe',
    });
  });

  it('passes on a definite answer from the extractor, e.g. a JavaScript-only page', async () => {
    fetchMock.mockResolvedValue(plainPage());

    const failure = await rejection(
      importRecipeFromUrl('https://blog.example/app', {
        aiExtractor: ai(async () => {
          throw new ImportError('needs JavaScript', 422, 'client_rendered', { contentChars: 0 });
        }),
      })
    );

    expect(failure).toMatchObject({ status: 422, code: 'client_rendered' });
    expect(entry(info, 'recipe_import.ai_fallback').ai).toMatchObject({
      outcome: 'rejected',
      error: { code: 'client_rendered', contentChars: 0 },
    });
  });

  it('reports ai_unavailable when the AI provider fails and nothing else was found', async () => {
    fetchMock.mockResolvedValue(plainPage());

    const failure = await rejection(
      importRecipeFromUrl('https://blog.example/soup', {
        aiExtractor: ai(async () => {
          throw new AiProviderError('timeout', 'The AI provider did not answer in time');
        }),
      })
    );

    expect(failure).toMatchObject({ status: 503, code: 'ai_unavailable' });
    expect(entry(warn, 'recipe_import.failed')).toMatchObject({
      stage: 'ai',
      code: 'ai_unavailable',
      ai: { outcome: 'failed', error: { code: 'timeout', message: 'The AI provider did not answer in time' } },
    });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('reports bugs in the AI layer instead of hiding them', async () => {
    fetchMock.mockResolvedValue(plainPage());
    const bug = new TypeError('cannot read x of undefined');

    const failure = await rejection(
      importRecipeFromUrl('https://blog.example/soup', {
        aiExtractor: ai(async () => {
          throw bug;
        }),
      })
    );

    expect(failure).toBe(bug);
    expect(entry(error, 'recipe_import.failed')).toMatchObject({ stage: 'ai', code: 'unknown' });
    expect(Sentry.captureException).toHaveBeenCalledWith(bug, expect.anything());
  });
});
