import { afterEach, describe, expect, it, vi } from 'vitest';
import { applyReimport, saveImportDraft, takeImport, takeImportDraft, type ImportedRecipeDraft } from '@/lib/importDraft';

const draft = {
  title: 'Imported',
  sourceUrl: 'https://example.com/r',
} as unknown as ImportedRecipeDraft;

afterEach(() => {
  sessionStorage.clear();
  vi.restoreAllMocks();
});

describe('import draft storage', () => {
  it('returns the saved draft exactly once', () => {
    saveImportDraft(draft);
    expect(takeImportDraft()).toEqual(draft);
    expect(takeImportDraft()).toBeNull();
  });

  it('returns null for corrupt or title-less drafts and still clears them', () => {
    sessionStorage.setItem('recipe-book.importDraft', '{bad json');
    expect(takeImportDraft()).toBeNull();
    sessionStorage.setItem('recipe-book.importDraft', JSON.stringify({ description: 'x' }));
    expect(takeImportDraft()).toBeNull();
    expect(sessionStorage.getItem('recipe-book.importDraft')).toBeNull();
  });

  it('keeps how the draft was imported apart from the draft itself', () => {
    saveImportDraft(draft, { method: 'photo', aiUsed: true });
    expect(takeImport()).toEqual({ draft, info: { method: 'photo', aiUsed: true } });
  });

  it('keeps only known missing fields of the import info', () => {
    saveImportDraft(draft, { method: 'url', aiUsed: true, missing: ['servings', 'image'] });
    sessionStorage.setItem(
      'recipe-book.importDraft',
      JSON.stringify({ ...draft, importInfo: { method: 'url', aiUsed: true, missing: ['image', 'nonsense', 'time'] } })
    );
    expect(takeImport()?.info).toEqual({ method: 'url', aiUsed: true, missing: ['time', 'image'] });
  });

  it('ignores missing or unknown import info', () => {
    saveImportDraft(draft);
    expect(takeImport()).toEqual({ draft, info: null });

    sessionStorage.setItem(
      'recipe-book.importDraft',
      JSON.stringify({ ...draft, importInfo: { method: 'fax', aiUsed: true } })
    );
    expect(takeImport()).toEqual({ draft, info: null });
  });

  it('swallows storage errors', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    expect(() => saveImportDraft(draft)).not.toThrow();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(takeImportDraft()).toBeNull();
  });
});

describe('applyReimport', () => {
  const current = {
    title: 'My pancakes',
    ingredients: [{ name: 'flour', amount: 200, unit: 'g' }],
    instructions: ['Mix'],
    imageUrl: 'https://example.com/old.jpg',
    videoUrl: 'https://www.youtube.com/watch?v=old',
    servedWith: [{ recipeId: 'r2', title: 'Syrup' }],
  };

  it('keeps the current title when the import has none', () => {
    const next = applyReimport(current, { title: '  ', ingredients: [], instructions: ['Fry'] });
    expect(next.title).toBe('My pancakes');
    expect(next.instructions).toEqual(['Fry']);
    expect(next.ingredients).toEqual([]);
    expect(next.servedWith).toEqual([{ recipeId: 'r2', title: 'Syrup' }]);
  });

  it('prefers the imported photo and video over the old ones', () => {
    const next = applyReimport(current, {
      title: 'Pancakes',
      ingredients: [],
      instructions: [],
      imageUrl: 'https://example.com/new.jpg',
      videoUrl: 'https://www.youtube.com/watch?v=new',
    });
    expect(next.imageUrl).toBe('https://example.com/new.jpg');
    expect(next.videoUrl).toBe('https://www.youtube.com/watch?v=new');
  });
});