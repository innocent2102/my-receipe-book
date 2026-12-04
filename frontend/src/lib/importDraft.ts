import type { RecipeFormValues } from '../components/RecipeForm';

/** A recipe parsed from a website, waiting for the user to review it on the add page. */
export type ImportedRecipeDraft = RecipeFormValues & { sourceUrl?: string };

/** How a draft was imported, so the user can report an import that went wrong. */
export type ImportInfo = { method: 'url' | 'photo'; aiUsed: boolean };

const DRAFT_KEY = 'recipe-book.importDraft';
const INFO_KEY = 'importInfo';

/** Session storage keeps the draft out of the URL and clears it when the tab closes. */
export function saveImportDraft(draft: ImportedRecipeDraft, info?: ImportInfo): void {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(info ? { ...draft, [INFO_KEY]: info } : draft));
  } catch {
    // Private-mode quota errors just mean the add page opens empty.
  }
}

function readImportInfo(value: unknown): ImportInfo | null {
  if (!value || typeof value !== 'object') return null;
  const { method, aiUsed } = value as Record<string, unknown>;
  if (method !== 'url' && method !== 'photo') return null;
  return { method, aiUsed: aiUsed === true };
}

/** Reads the draft and how it was imported once; a reload of the add page starts clean. */
export function takeImport(): { draft: ImportedRecipeDraft; info: ImportInfo | null } | null {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    sessionStorage.removeItem(DRAFT_KEY);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as ImportedRecipeDraft & { [INFO_KEY]?: unknown };
    if (typeof parsed?.title !== 'string') return null;
    const { [INFO_KEY]: info, ...draft } = parsed;
    return { draft, info: readImportInfo(info) };
  } catch {
    return null;
  }
}

/** Reads only the draft once. */
export function takeImportDraft(): ImportedRecipeDraft | null {
  return takeImport()?.draft ?? null;
}
