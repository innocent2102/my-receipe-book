import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveImportDraft, takeImport, takeImportDraft, type ImportedRecipeDraft } from '@/lib/importDraft';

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
