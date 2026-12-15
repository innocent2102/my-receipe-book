import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  RECIPE_EXPORT_FORMAT,
  RECIPE_EXPORT_VERSION,
  buildExportFile,
  downloadRecipeExport,
  exportDateStamp,
  slugify,
  toExportRecipe,
} from '@/lib/recipeExport';

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('toExportRecipe', () => {
  it('keeps portable fields and strips server-only data', () => {
    const recipe = {
      id: 'r1',
      userId: 'u1',
      createdAt: '2024-01-01',
      title: 'Soup',
      description: 'Hot',
      ingredients: [{ id: 'i1', name: 'Water', amount: 1, unit: 'l' }],
      instructions: ['Boil'],
      prepTime: 0,
      cookTime: 10,
      servings: 2,
      calories: 380,
      tags: ['quick'],
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
      imageUrl: 'https://example.com/a.jpg',
    };
    expect(toExportRecipe(recipe)).toEqual({
      title: 'Soup',
      description: 'Hot',
      ingredients: [{ name: 'Water', amount: 1, unit: 'l' }],
      instructions: ['Boil'],
      prepTime: 0,
      cookTime: 10,
      servings: 2,
      calories: 380,
      tags: ['quick'],
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
      imageUrl: 'https://example.com/a.jpg',
    });
  });

  it('keeps where an imported recipe came from, and a source name only with its link', () => {
    expect(
      toExportRecipe({ title: 'Soup', sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', sourceName: 'Chef' })
    ).toMatchObject({ sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', sourceName: 'Chef' });
    expect(toExportRecipe({ title: 'Soup', sourceName: 'Chef' })).not.toHaveProperty('sourceName');
  });

  it('omits empty optional fields, local image ids and fills missing ingredient values', () => {
    const result = toExportRecipe({
      title: 'Bare',
      description: '',
      ingredients: [{}],
      tags: [],
      imageUrl: '/api/images/abc',
    });
    expect(result).toEqual({
      title: 'Bare',
      ingredients: [{ name: '', amount: 0, unit: '' }],
      instructions: [],
    });
  });

  it('defaults missing ingredient and instruction lists to empty arrays', () => {
    expect(toExportRecipe({ title: 'x' })).toEqual({ title: 'x', ingredients: [], instructions: [] });
  });

  it('keeps step timers, including an explicitly empty list, and the rating and notes', () => {
    const timers = [{ step: 1, seconds: 1200, maxSeconds: 1500, text: '20–25 minutes', label: 'Bake' }];
    expect(toExportRecipe({ title: 'Cake', instructions: ['Mix', 'Bake'], timers, rating: 4, notes: 'Less sugar' })).toMatchObject({
      timers,
      rating: 4,
      notes: 'Less sugar',
    });
    expect(toExportRecipe({ title: 'Cake', timers: [] })).toHaveProperty('timers', []);
  });

  it('exports recipe links by title and keeps web links with their name', () => {
    const result = toExportRecipe({
      title: 'Steak',
      servedWith: [
        { recipeId: 'r2', title: 'Fries' },
        { url: 'https://example.com/sauce', title: 'Pepper sauce' },
        { url: 'https://example.com/wine', title: 'https://example.com/wine' },
      ],
    });
    expect(result.servedWith).toEqual([
      { recipe: 'Fries' },
      { url: 'https://example.com/sauce', title: 'Pepper sauce' },
      { url: 'https://example.com/wine' },
    ]);
  });
});

describe('buildExportFile', () => {
  it('wraps recipes with the format header and survives a JSON round trip', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2024-06-01T10:00:00.000Z'));
    const file = buildExportFile([
      { title: 'A', ingredients: [{ name: 'Salt', amount: 1, unit: 'tsp' }], instructions: ['Mix'] },
    ]);
    expect(file.format).toBe(RECIPE_EXPORT_FORMAT);
    expect(file.version).toBe(RECIPE_EXPORT_VERSION);
    expect(file.exportedAt).toBe('2024-06-01T10:00:00.000Z');
    expect(JSON.parse(JSON.stringify(file))).toEqual(file);
    expect(exportDateStamp()).toBe('2024-06-01');
  });
});

describe('slugify', () => {
  it.each([
    ['Żurek z jajkiem!', 'zurek-z-jajkiem'],
    ['  Crème brûlée  ', 'creme-brulee'],
    ['***', 'recipe'],
    ['', 'recipe'],
  ])('%s -> %s', (input, expected) => {
    expect(slugify(input)).toBe(expected);
  });

  it('caps the length at 60 characters', () => {
    expect(slugify('a'.repeat(100))).toHaveLength(60);
  });
});

describe('downloadRecipeExport', () => {
  it('creates a JSON blob and clicks a temporary link', async () => {
    let blob: Blob | undefined;
    const createUrl = vi.fn((value: Blob) => {
      blob = value;
      return 'blob:x';
    });
    const revokeUrl = vi.fn();
    Object.assign(URL, { createObjectURL: createUrl, revokeObjectURL: revokeUrl });
    let clickedLink: HTMLAnchorElement | undefined;
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        clickedLink = this;
      });

    downloadRecipeExport([{ title: 'Soup' }], 'my-recipes');

    expect(click).toHaveBeenCalledTimes(1);
    expect(clickedLink?.download).toBe('my-recipes.json');
    expect(clickedLink?.getAttribute('href')).toBe('blob:x');
    expect(revokeUrl).toHaveBeenCalledWith('blob:x');
    expect(document.querySelector('a')).toBeNull();
    expect(blob?.type).toBe('application/json');
    const parsed = JSON.parse(await blob!.text());
    expect(parsed.recipes).toEqual([{ title: 'Soup', ingredients: [], instructions: [] }]);
  });
});
