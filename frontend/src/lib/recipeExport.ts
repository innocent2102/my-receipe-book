/** Portable JSON format for exporting/importing recipes between installs. */

import type { RecipeTimer } from './durations';

export const RECIPE_EXPORT_FORMAT = 'my-receipe-book.recipes';
export const RECIPE_EXPORT_VERSION = 1;

export type ExportIngredient = {
  name: string;
  amount: number;
  unit: string;
};

/**
 * Recipe links are stored by title, since ids differ between installs; the import
 * matches them against the recipes in the same file and then the user's own recipes.
 */
export type ExportServedWith = { recipe: string } | { url: string; title?: string };

export type ExportRecipe = {
  title: string;
  description?: string;
  ingredients: ExportIngredient[];
  instructions: string[];
  prepTime?: number;
  cookTime?: number;
  servings?: number;
  calories?: number;
  /** Cooking timers of the steps (`step` indexes `instructions`). */
  timers?: RecipeTimer[];
  rating?: number;
  notes?: string;
  tags?: string[];
  videoUrl?: string;
  imageUrl?: string;
  /** Where an imported recipe came from, e.g. a YouTube video, and who published it. */
  sourceUrl?: string;
  sourceName?: string;
  servedWith?: ExportServedWith[];
};

export type RecipeExportFile = {
  format: typeof RECIPE_EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  recipes: ExportRecipe[];
};

type SourceRecipe = {
  title: string;
  description?: string;
  ingredients?: { name?: string; amount?: number; unit?: string }[];
  instructions?: string[];
  prepTime?: number;
  cookTime?: number;
  servings?: number;
  calories?: number;
  timers?: RecipeTimer[];
  rating?: number;
  notes?: string;
  tags?: string[];
  videoUrl?: string;
  imageUrl?: string;
  sourceUrl?: string;
  sourceName?: string;
  servedWith?: ({ recipeId: string; title: string } | { url: string; title: string })[];
};

function toExportServedWith(link: NonNullable<SourceRecipe['servedWith']>[number]): ExportServedWith {
  if ('url' in link) {
    return link.title && link.title !== link.url ? { url: link.url, title: link.title } : { url: link.url };
  }
  return { recipe: link.title };
}

/** Strips ids/ownership/timestamps so the file is portable across accounts. */
export function toExportRecipe(recipe: SourceRecipe): ExportRecipe {
  return {
    title: recipe.title,
    ...(recipe.description ? { description: recipe.description } : {}),
    ingredients: (recipe.ingredients ?? []).map((ing) => ({
      name: ing.name ?? '',
      amount: ing.amount ?? 0,
      unit: ing.unit ?? '',
    })),
    instructions: recipe.instructions ?? [],
    ...(recipe.prepTime != null ? { prepTime: recipe.prepTime } : {}),
    ...(recipe.cookTime != null ? { cookTime: recipe.cookTime } : {}),
    ...(recipe.servings != null ? { servings: recipe.servings } : {}),
    ...(recipe.calories != null ? { calories: recipe.calories } : {}),
    ...(recipe.timers ? { timers: recipe.timers.map((timer) => ({ ...timer })) } : {}),
    ...(recipe.rating != null ? { rating: recipe.rating } : {}),
    ...(recipe.notes ? { notes: recipe.notes } : {}),
    ...(recipe.tags && recipe.tags.length > 0 ? { tags: recipe.tags } : {}),
    ...(recipe.videoUrl ? { videoUrl: recipe.videoUrl } : {}),
    // Uploaded photos live behind a local id, which means nothing on another install;
    // only absolute addresses survive the round trip.
    ...(/^https?:\/\//i.test(recipe.imageUrl ?? '') ? { imageUrl: recipe.imageUrl } : {}),
    ...(recipe.sourceUrl ? { sourceUrl: recipe.sourceUrl } : {}),
    ...(recipe.sourceUrl && recipe.sourceName ? { sourceName: recipe.sourceName } : {}),
    ...(recipe.servedWith && recipe.servedWith.length > 0
      ? { servedWith: recipe.servedWith.map(toExportServedWith) }
      : {}),
  };
}

export function buildExportFile(recipes: SourceRecipe[]): RecipeExportFile {
  return {
    format: RECIPE_EXPORT_FORMAT,
    version: RECIPE_EXPORT_VERSION,
    exportedAt: new Date().toISOString(),
    recipes: recipes.map(toExportRecipe),
  };
}

/** Turns a title into a safe, readable filename stem. */
export function slugify(value: string): string {
  const slug = value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || 'recipe';
}

export function downloadRecipeExport(recipes: SourceRecipe[], filenameStem: string): void {
  const payload = buildExportFile(recipes);
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${filenameStem}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

export function exportDateStamp(): string {
  return new Date().toISOString().slice(0, 10);
}
