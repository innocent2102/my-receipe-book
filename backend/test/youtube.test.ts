import { describe, expect, it, vi } from 'vitest';
import { AiProviderError } from '../src/recipeAi/errors.js';
import type { RecipeAiProvider } from '../src/recipeAi/provider.js';
import { ImportError } from '../src/recipeImport/fetchPage.js';
import {
  YouTubeImporter,
  createYouTubeClient,
  recipeLinksIn,
  youTubeVideoId,
  type YouTubeClient,
  type YouTubeVideo,
} from '../src/recipeImport/youtube.js';

describe('youTubeVideoId', () => {
  it.each([
    ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s', 'dQw4w9WgXcQ'],
    ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://youtu.be/dQw4w9WgXcQ?si=abc', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/shorts/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
    ['https://www.youtube.com/embed/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
  ])('reads %s', (url, id) => {
    expect(youTubeVideoId(url)).toBe(id);
  });

  it.each([
    'https://www.youtube.com/@channel',
    'https://www.youtube.com/watch?v=short',
    'https://evil.example/watch?v=dQw4w9WgXcQ',
    'javascript:alert(1)',
    'not a url',
  ])('rejects %s', (url) => {
    expect(youTubeVideoId(url)).toBeNull();
  });
});

describe('recipeLinksIn', () => {
  it('puts links next to a recipe word first and skips social, shop and support links', () => {
    const description = [
      'My blog: https://blog.example/about',
      'Instagram: https://www.instagram.com/cook',
      'Pan I use: https://amazon.com/dp/123 and https://amzn.to/xyz',
      'Full recipe here: https://blog.example/shakshuka.',
      'Support me https://patreon.com/cook',
    ].join('\n');

    expect(recipeLinksIn(description)).toEqual(['https://blog.example/shakshuka', 'https://blog.example/about']);
  });
});

describe('createYouTubeClient', () => {
  const ok = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const item = {
    snippet: {
      title: ' Soup ',
      description: 'desc',
      channelTitle: 'Chef',
      thumbnails: { default: { url: 'https://i.ytimg.com/d.jpg' }, high: { url: 'https://i.ytimg.com/h.jpg' } },
    },
    status: { privacyStatus: 'unlisted' },
  };

  it('returns the video and caches it', async () => {
    const fetchImpl = vi.fn(async () => ok({ items: [item] }));
    const client = createYouTubeClient('key-1', { fetchImpl: fetchImpl as unknown as typeof fetch });

    const video = await client.fetchVideo('dQw4w9WgXcQ');
    await client.fetchVideo('dQw4w9WgXcQ');

    expect(video).toEqual({
      id: 'dQw4w9WgXcQ',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      title: 'Soup',
      description: 'desc',
      channelTitle: 'Chef',
      thumbnailUrl: 'https://i.ytimg.com/h.jpg',
    });
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['a private video', ok({ items: [{ ...item, status: { privacyStatus: 'private' } }] }), 404, 'video_unavailable'],
    ['a missing video', ok({ items: [] }), 404, 'video_unavailable'],
    ['an exhausted quota', ok({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403), 503, 'youtube_quota'],
    ['too many requests', ok({}, 429), 503, 'youtube_quota'],
    ['a rejected key', ok({ error: { errors: [{ reason: 'keyInvalid' }] } }, 400), 503, 'youtube_unavailable'],
  ])('maps %s to %s', async (_name, response, status, code) => {
    const client = createYouTubeClient('key', { fetchImpl: (async () => response) as unknown as typeof fetch });
    await expect(client.fetchVideo('dQw4w9WgXcQ')).rejects.toMatchObject({ status, code });
  });

  it('reports a network failure as youtube_unavailable', async () => {
    const client = createYouTubeClient('key', {
      fetchImpl: (async () => {
        throw new TypeError('fetch failed');
      }) as unknown as typeof fetch,
    });
    await expect(client.fetchVideo('dQw4w9WgXcQ')).rejects.toMatchObject({ code: 'youtube_unavailable' });
  });
});

describe('YouTubeImporter', () => {
  const URL = 'https://youtu.be/dQw4w9WgXcQ';
  const video = (description: string): YouTubeVideo => ({
    id: 'dQw4w9WgXcQ',
    url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    title: 'Pancakes in 5 minutes',
    description,
    channelTitle: 'Chef',
    thumbnailUrl: 'https://i.ytimg.com/h.jpg',
  });
  const recipeText =
    'Ingredients: 200 g flour, 300 ml milk, 2 eggs. Whisk everything together and fry thin pancakes on a hot pan.';

  const setup = (description: string, { website = vi.fn(), ai = vi.fn() } = {}) => {
    const client: YouTubeClient = { fetchVideo: vi.fn(async () => video(description)) };
    const aiProvider = { name: 'fake', extractRecipe: ai } as unknown as RecipeAiProvider;
    return { importer: new YouTubeImporter({ client, aiProvider, importWebsite: website }), website, ai };
  };

  it('tries the next description link when the first has no structured recipe', async () => {
    const website = vi
      .fn()
      .mockResolvedValueOnce({ method: 'heuristic', draft: { title: 'Guess', ingredients: [], instructions: [] } })
      .mockResolvedValueOnce({
        method: 'json-ld',
        draft: {
          title: 'Pancakes',
          ingredients: [{ name: 'flour', amount: 200, unit: 'g' }],
          instructions: ['Fry.'],
          sourceUrl: 'https://b.example/pancakes',
          sourceName: 'B Kitchen',
        },
      });
    const { importer, ai } = setup('https://a.example/x https://b.example/pancakes', { website });

    const result = await importer.import(URL, { aiAvailable: true, useAi: true });

    expect(result).toMatchObject({
      kind: 'draft',
      method: 'youtube-website',
      aiUsed: false,
      recipePageUrl: 'https://b.example/pancakes',
      draft: { title: 'Pancakes', sourceName: 'Chef', sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
    });
    expect(ai).not.toHaveBeenCalled();
  });

  it('needs confirmation before the AI reads the description', async () => {
    const { importer, ai } = setup(recipeText);
    expect(await importer.import(URL, { aiAvailable: true })).toMatchObject({ kind: 'ai_confirmation_required' });
    expect(ai).not.toHaveBeenCalled();
  });

  it('refuses a description too short to hold a recipe, before any AI', async () => {
    const { importer, ai } = setup('New video! https://instagram.com/chef');
    await expect(importer.import(URL, { aiAvailable: true, useAi: true })).rejects.toMatchObject({
      code: 'insufficient_description',
      status: 422,
    });
    expect(ai).not.toHaveBeenCalled();
  });

  it('reports ai_unavailable when the user may not use the AI', async () => {
    const { importer } = setup(recipeText);
    await expect(importer.import(URL, { aiAvailable: false, useAi: true })).rejects.toBeInstanceOf(ImportError);
    await expect(importer.import(URL, { aiAvailable: false })).rejects.toMatchObject({ code: 'ai_unavailable' });
  });

  it('turns an AI outage into ai_unavailable', async () => {
    const ai = vi.fn().mockRejectedValue(new AiProviderError('unavailable', 'down'));
    const { importer } = setup(recipeText, { ai });
    await expect(importer.import(URL, { aiAvailable: true, useAi: true })).rejects.toMatchObject({
      code: 'ai_unavailable',
    });
  });

  it('reports a link that is not a video as invalid_url', async () => {
    const { importer } = setup(recipeText);
    await expect(importer.import('https://www.youtube.com/feed/trending', { aiAvailable: true })).rejects.toMatchObject({
      code: 'invalid_url',
    });
  });
});
