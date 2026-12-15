import type { RecipeFormValues } from '../components/RecipeForm';
import type { TranslationKey } from '../i18n/translations';

/** A recipe parsed from a website, waiting for the user to review it on the add page. */
export type ImportedRecipeDraft = RecipeFormValues & { sourceUrl?: string; sourceName?: string };

/** Fields the source did not state, which the add page asks the user to fill in. */
export const MISSING_FIELDS = ['description', 'ingredients', 'instructions', 'quantities', 'time', 'servings', 'image'] as const;
export type MissingField = (typeof MISSING_FIELDS)[number];

/**
 * How a draft was imported, so the user can report an import that went wrong; `missing`
 * lists what the source did not say.
 */
export type ImportInfo = { method: 'url' | 'photo'; aiUsed: boolean; missing?: MissingField[] };

export function readMissingFields(value: unknown): MissingField[] {
  if (!Array.isArray(value)) return [];
  return MISSING_FIELDS.filter((field) => value.includes(field));
}

/** "description, servings" in the current language. */
export function describeMissingFields(fields: MissingField[], t: (key: TranslationKey) => string): string {
  return fields.map((field) => t(`importMissing.${field}`)).join(', ');
}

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
  const { method, aiUsed, missing } = value as Record<string, unknown>;
  if (method !== 'url' && method !== 'photo') return null;
  const fields = readMissingFields(missing);
  return { method, aiUsed: aiUsed === true, ...(fields.length > 0 ? { missing: fields } : {}) };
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

/**
 * The recipe form's values after importing the recipe again: the new import replaces what
 * came from the source, while what the user added personally — rating, notes, linked
 * dishes and their own tags — stays. Imports carry no timers, so they are detected again
 * from the new steps, and the old photo stays when the new import has none.
 */
export function applyReimport(current: RecipeFormValues, draft: ImportedRecipeDraft): RecipeFormValues {
  const tags = [...(current.tags ?? [])];
  for (const tag of draft.tags ?? []) {
    if (!tags.some((existing) => existing.toLocaleLowerCase() === tag.toLocaleLowerCase())) tags.push(tag);
  }
  return {
    title: draft.title.trim() || current.title,
    description: draft.description,
    ingredients: draft.ingredients ?? [],
    instructions: draft.instructions ?? [],
    prepTime: draft.prepTime,
    cookTime: draft.cookTime,
    servings: draft.servings,
    calories: draft.calories,
    timers: draft.timers,
    tags,
    videoUrl: draft.videoUrl ?? current.videoUrl,
    imageUrl: draft.imageUrl ?? current.imageUrl,
    rating: current.rating,
    notes: current.notes,
    servedWith: current.servedWith,
  };
}
