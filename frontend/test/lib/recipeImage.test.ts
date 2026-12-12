import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RECIPE_IMAGE_MAX_BYTES,
  findRecipeImages,
  imageFileFromTransfer,
  isDisplayableImageUrl,
  readImageFromClipboard,
  recipeCoverUrl,
  uploadRecipeImage,
} from '@/lib/recipeImage';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('isDisplayableImageUrl', () => {
  it.each([
    ['/api/images/abc', true],
    ['  https://cdn.example.com/a.jpg ', true],
    ['http://example.com/a.png', true],
    ['data:image/png;base64,AAA', false],
    ['javascript:alert(1)', false],
    ['/other/path.jpg', false],
    ['', false],
    [null, false],
    [undefined, false],
  ])('%s -> %s', (value, expected) => {
    expect(isDisplayableImageUrl(value)).toBe(expected);
  });
});

describe('recipeCoverUrl', () => {
  const video = 'https://youtu.be/dQw4w9WgXcQ';
  const thumb = 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg';

  it.each([
    [{ imageUrl: ' /api/images/1 ', videoUrl: video }, '/api/images/1'],
    [{ videoUrl: video }, thumb],
    [{ imageUrl: 'javascript:alert(1)', videoUrl: video }, thumb],
    [{ videoUrl: 'https://vimeo.com/123' }, undefined],
    [{}, undefined],
  ])('%o -> %s', (recipe, expected) => {
    expect(recipeCoverUrl(recipe)).toBe(expected);
  });
});

describe('imageFileFromTransfer', () => {
  it('picks the first supported image file', () => {
    const text = new File(['x'], 'a.txt', { type: 'text/plain' });
    const png = new File(['x'], 'a.png', { type: 'image/png' });
    expect(imageFileFromTransfer({ files: [text, png] } as unknown as DataTransfer)).toBe(png);
    expect(imageFileFromTransfer({ files: [text] } as unknown as DataTransfer)).toBeNull();
    expect(imageFileFromTransfer(null)).toBeNull();
  });
});

describe('readImageFromClipboard', () => {
  function setClipboard(value: unknown) {
    Object.defineProperty(navigator, 'clipboard', { value, configurable: true });
  }

  it('returns null when the clipboard API is unavailable', async () => {
    setClipboard(undefined);
    expect(await readImageFromClipboard()).toBeNull();
  });

  it('returns the first image item as a File', async () => {
    setClipboard({
      read: async () => [
        { types: ['text/plain'], getType: vi.fn() },
        { types: ['text/html', 'image/png'], getType: async () => new Blob(['img'], { type: 'image/png' }) },
      ],
    });
    const file = await readImageFromClipboard();
    expect(file?.name).toBe('pasted.png');
    expect(file?.type).toBe('image/png');
  });

  it('returns null when access is denied', async () => {
    setClipboard({ read: () => Promise.reject(new Error('denied')) });
    expect(await readImageFromClipboard()).toBeNull();
  });
});

describe('uploadRecipeImage', () => {
  const png = new File(['data'], 'a.png', { type: 'image/png' });

  it('rejects unsupported types and too large files without calling fetch', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await uploadRecipeImage(new File(['x'], 'a.bmp', { type: 'image/bmp' }))).toEqual({
      errorCode: 'unsupported_type',
    });
    const big = new File(['x'], 'big.png', { type: 'image/png' });
    Object.defineProperty(big, 'size', { value: RECIPE_IMAGE_MAX_BYTES + 1 });
    expect(await uploadRecipeImage(big)).toEqual({ errorCode: 'too_large' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('posts the raw bytes and returns the stored url', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({ success: true, data: { url: '/api/images/1' } })
    );
    vi.stubGlobal('fetch', fetchMock);
    expect(await uploadRecipeImage(png)).toEqual({ url: '/api/images/1' });
    expect(fetchMock).toHaveBeenCalledWith('/api/images', {
      method: 'POST',
      headers: { 'Content-Type': 'image/png' },
      body: png,
    });
  });

  it('maps server errors and network failures to error codes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ code: 'too_large' }, 413)));
    expect(await uploadRecipeImage(png)).toEqual({ errorCode: 'too_large' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('nope', { status: 500 })));
    expect(await uploadRecipeImage(png)).toEqual({ errorCode: 'generic' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    expect(await uploadRecipeImage(png)).toEqual({ errorCode: 'generic' });
  });
});

describe('findRecipeImages', () => {
  const recipe = {
    title: 'Tomato soup',
    description: '',
    ingredients: [{ name: ' Tomatoes ' }, { name: '' }, {}],
    sourceUrl: 'https://cook.example/soup',
  };

  it('sends the recipe and keeps only displayable suggestions', async () => {
    const good = { imageUrl: 'https://img.example/a.jpg', pageUrl: 'https://cook.example/soup', origin: 'source' };
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        success: true,
        data: { candidates: [good, { ...good, imageUrl: 'javascript:alert(1)' }] },
        meta: { aiUsed: true },
      })
    );
    vi.stubGlobal('fetch', fetchMock);

    expect(await findRecipeImages(recipe)).toEqual({ suggestions: [good], aiUsed: true });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/recipes/image-suggestions');
    expect(JSON.parse(init.body as string)).toEqual({
      title: 'Tomato soup',
      ingredients: ['Tomatoes'],
      sourceUrl: 'https://cook.example/soup',
    });
  });

  it('maps server errors and network failures to error codes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ success: false, code: 'no_image_found' }, 422)));
    expect(await findRecipeImages(recipe)).toEqual({ errorCode: 'no_image_found' });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('nope', { status: 502 })));
    expect(await findRecipeImages(recipe)).toEqual({ errorCode: 'generic' });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    expect(await findRecipeImages(recipe)).toEqual({ errorCode: 'network' });
  });
});