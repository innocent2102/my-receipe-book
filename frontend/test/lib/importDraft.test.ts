import { afterEach, describe, expect, it, vi } from 'vitest';
import { saveImportDraft, takeImportDraft, type ImportedRecipeDraft } from '@/lib/importDraft';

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
