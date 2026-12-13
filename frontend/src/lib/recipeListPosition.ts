/**
 * Remembers where the user was on the recipe list (filters, page and scroll offset) when they
 * open or edit a recipe, so coming back to the list returns them to the same spot.
 * Kept in sessionStorage: one snapshot per tab, consumed by the next visit to the list.
 */
export type RecipeListPosition = {
  search: string;
  tagFilter: string | null;
  page: number;
  scrollY: number;
};

const STORAGE_KEY = 'recipe-book.recipeListPosition';

export function saveRecipeListPosition(position: RecipeListPosition): void {
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(position));
  } catch {
    // Storage disabled — the list simply starts from the top next time.
  }
}

/** Returns the saved position (if any) and forgets it, so it is restored only once. */
export function takeRecipeListPosition(): RecipeListPosition | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    window.sessionStorage.removeItem(STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<RecipeListPosition>;
    return {
      search: typeof value.search === 'string' ? value.search : '',
      tagFilter: typeof value.tagFilter === 'string' && value.tagFilter ? value.tagFilter : null,
      page: Number.isInteger(value.page) && (value.page as number) > 0 ? (value.page as number) : 1,
      scrollY: typeof value.scrollY === 'number' && value.scrollY > 0 ? value.scrollY : 0,
    };
  } catch {
    return null;
  }
}
