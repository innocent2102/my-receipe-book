import { afterEach, describe, expect, it, vi } from 'vitest';
import { prepareRecipePhoto, readRecipeFromPhoto } from '@/lib/recipePhoto';
import { jsonResponse } from '../utils/render';

afterEach(() => {
  vi.unstubAllGlobals();
});

const photo = (type = 'image/jpeg', size = 3) => new Blob([new Uint8Array(size)], { type });

describe('readRecipeFromPhoto', () => {
  it('posts the raw photo and returns the draft', async () => {
    const draft = { title: 'Pancakes', ingredients: [], instructions: ['Fry'] };
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: draft }));
    vi.stubGlobal('fetch', fetchMock);
    const blob = photo();

    expect(await readRecipeFromPhoto(blob)).toEqual({ draft });
    expect(fetchMock).toHaveBeenCalledWith('/api/recipes/from-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body: blob,
    });
  });

  it('rejects unsupported and oversized photos without a request', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    expect(await readRecipeFromPhoto(photo('image/heic'))).toEqual({ errorCode: 'unsupported_type' });
    expect(await readRecipeFromPhoto(photo('image/png', 10 * 1024 * 1024 + 1))).toEqual({
      errorCode: 'too_large',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps failures to error codes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ success: false, code: 'rate_limited' }, 429)));
    expect(await readRecipeFromPhoto(photo())).toEqual({ errorCode: 'rate_limited' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('too big', { status: 413 })));
    expect(await readRecipeFromPhoto(photo())).toEqual({ errorCode: 'too_large' });

    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(jsonResponse({ success: false }, 500)));
    expect(await readRecipeFromPhoto(photo())).toEqual({ errorCode: 'generic' });

    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('offline')));
    expect(await readRecipeFromPhoto(photo())).toEqual({ errorCode: 'network' });
  });
});

describe('prepareRecipePhoto', () => {
  it('returns the original file when the browser cannot decode images', async () => {
    vi.stubGlobal('createImageBitmap', undefined);
    const blob = photo('image/heic');
    expect(await prepareRecipePhoto(blob)).toBe(blob);
  });

  it('keeps small photos in a supported format untouched', async () => {
    const close = vi.fn();
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 800, height: 600, close }));
    const blob = photo();
    expect(await prepareRecipePhoto(blob)).toBe(blob);
    expect(close).toHaveBeenCalled();
  });

  it('shrinks large photos to JPEG with the longer edge at 2048 px', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue({ width: 4096, height: 3072, close: vi.fn() }));
    const jpeg = photo('image/jpeg', 5);
    const drawImage = vi.fn();
    const canvas = {
      width: 0,
      height: 0,
      getContext: () => ({ drawImage }),
      toBlob: (done: (blob: Blob | null) => void, type: string, quality: number) => {
        expect([type, quality]).toEqual(['image/jpeg', 0.85]);
        done(jpeg);
      },
    };
    const createElement = document.createElement.bind(document);
    const spy = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tag: string) => (tag === 'canvas' ? (canvas as never) : createElement(tag)));

    expect(await prepareRecipePhoto(photo('image/png'))).toBe(jpeg);
    expect([canvas.width, canvas.height]).toEqual([2048, 1536]);
    expect(drawImage).toHaveBeenCalledWith(expect.anything(), 0, 0, 2048, 1536);
    spy.mockRestore();
  });

  it('falls back to the original file when decoding fails', async () => {
    vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new Error('HEIC')));
    const blob = photo('image/heic');
    expect(await prepareRecipePhoto(blob)).toBe(blob);
  });
});
