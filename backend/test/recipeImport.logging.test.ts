import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

vi.mock('dns/promises', () => {
  const lookup = vi.fn();
  return { lookup, default: { lookup } };
});
vi.mock('@sentry/node', () => ({ captureException: vi.fn() }));

import { lookup } from 'dns/promises';
import * as Sentry from '@sentry/node';
import { logger } from '../src/logging/index.js';
import {
  type AiRecipeExtractor,
  ImportError,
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
    const extractor = ai(async () => aiDraft);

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

  it('includes the fetch details when the page cannot be downloaded', async () => {
    fetchMock.mockResolvedValue(new Response('denied', { status: 403 }));

    await rejection(importRecipeFromUrl('https://blog.example/locked'));

    const log = entry(warn, 'recipe_import.failed');
    expect(log).toMatchObject({
      stage: 'fetch',
      code: 'fetch_failed',
      status: 502,
      details: { httpStatus: 403, reason: 'http_error', url: 'https://blog.example/locked' },
    });
    expect(log.page).toBeUndefined();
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
    const extractor = ai(async () => aiDraft);

    const draft = await importRecipeFromUrl('https://blog.example/soup', { aiExtractor: extractor });

    expect(draft).toMatchObject({ title: 'Soup', sourceUrl: 'https://blog.example/soup' });
    expect(extractor.extract).toHaveBeenCalledWith(
      expect.objectContaining({ url: 'https://blog.example/soup', html: expect.stringContaining('Boil water') })
    );

    const fallback = entry(info, 'recipe_import.ai_fallback');
    expect(fallback).toMatchObject({
      host: 'blog.example',
      ai: { extractor: 'test-model', outcome: 'succeeded' },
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
      imageSource: undefined,
      quality: { ingredientCount: 1, instructionCount: 1 },
    });
  });

  it.each([
    ['returns nothing', async () => null],
    ['returns an empty draft', async () => ({ ...aiDraft, ingredients: [], instructions: [] })],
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

  it('treats an AI error as no recipe found and logs the cause', async () => {
    fetchMock.mockResolvedValue(plainPage());

    const failure = await rejection(
      importRecipeFromUrl('https://blog.example/soup', {
        aiExtractor: ai(async () => {
          throw new Error('quota exceeded');
        }),
      })
    );

    expect(failure).toMatchObject({ status: 422, code: 'no_recipe_found' });
    expect(entry(warn, 'recipe_import.failed')).toMatchObject({
      stage: 'ai',
      ai: { outcome: 'failed', error: { name: 'Error', message: 'quota exceeded' } },
    });
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });
});
