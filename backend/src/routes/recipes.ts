import { Router, raw, type Response } from 'express';
import type { Database } from 'better-sqlite3';
import { getDatabase, isDbAvailable } from '../database.js';
import { requireRecipeUser } from '../recipeAuth.js';
import { rememberIngredientNames } from '../ingredientCatalog.js';
import { rememberTags } from '../tagCatalog.js';
import { rememberUnits } from '../unitCatalog.js';
import {
  createAiRecipeExtractor,
  findRecipeImages,
  importRecipe,
  importRecipeFromPhoto,
  isImportError,
  YouTubeImporter,
  createYouTubeClient,
  youTubeApiKeyFromEnv,
  youTubeVideoId,
  type AiRecipeExtractor,
  type YouTubeImportResult,
} from '../recipeImport/index.js';
import {
  createOpenAiProvider,
  recipeAiConfigFromEnv,
  AiProviderError,
  type AiImage,
  type RecipeAiProvider,
} from '../recipeAi/index.js';
import { AI_CREDIT_COST, canUseAiFeature } from '../aiFeatures.js';
import { deleteUnusedImage, imageIdFromUrl } from './images.js';
import { logger, reportError } from '../logging/index.js';

const router = Router();

let cachedAi:
  | { key: string; provider: RecipeAiProvider | null; extractor: AiRecipeExtractor | null }
  | undefined;

/** The configured AI model, or null when no OpenAI key is configured. */
function recipeAi() {
  const config = recipeAiConfigFromEnv();
  const key = config ? `${config.model}|${config.timeoutMs}|${config.apiKey}` : 'off';
  if (cachedAi?.key !== key) {
    const provider = config ? createOpenAiProvider(config) : null;
    cachedAi = { key, provider, extractor: provider ? createAiRecipeExtractor(provider) : null };
  }
  return cachedAi;
}

let cachedYouTube: { key: string; importer: YouTubeImporter } | undefined;

/** The YouTube adapter; it reports YouTube as unavailable when no API key is configured. */
function youTubeImporter(): YouTubeImporter {
  const apiKey = youTubeApiKeyFromEnv();
  const ai = recipeAi();
  const key = `${apiKey ?? 'off'}|${ai.key}`;
  if (cachedYouTube?.key !== key) {
    cachedYouTube = {
      key,
      importer: new YouTubeImporter({
        client: apiKey ? createYouTubeClient(apiKey) : null,
        aiProvider: ai.provider,
        importWebsite: importRecipe,
      }),
    };
  }
  return cachedYouTube.importer;
}

/** The AI fallback for URL imports, or null when no OpenAI key is configured. */
function recipeAiExtractor(): AiRecipeExtractor | null {
  return recipeAi().extractor;
}

function generateRecipeId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export type RecipeRow = {
  id: string;
  title: string;
  description: string | null;
  prep_time: number | null;
  cook_time: number | null;
  servings: number | null;
  tags: string | null;
  video_url: string | null;
  source_url: string | null;
  source_name?: string | null;
  image_url: string | null;
  served_with?: string | null;
  calories?: number | null;
  rating?: number | null;
  notes?: string | null;
  user_id: string | null;
  created_at: string;
  updated_at: string;
};

type IngredientRow = {
  id: string;
  recipe_id: string;
  name: string;
  amount: number;
  unit: string;
};

type InstructionRow = {
  id: string;
  recipe_id: string;
  step_number: number;
  instruction: string;
  timers?: string | null;
};

function parseTags(tags: string | null): string[] | undefined {
  if (!tags) return undefined;
  try {
    const parsed = JSON.parse(tags) as unknown;
    return Array.isArray(parsed) ? (parsed as string[]) : undefined;
  } catch {
    return undefined;
  }
}

export type RecipeInput = {
  title?: unknown;
  description?: unknown;
  ingredients?: unknown;
  instructions?: unknown;
  prepTime?: unknown;
  cookTime?: unknown;
  servings?: unknown;
  calories?: unknown;
  tags?: unknown;
  videoUrl?: unknown;
  sourceUrl?: unknown;
  sourceName?: unknown;
  imageUrl?: unknown;
  servedWith?: unknown;
  timers?: unknown;
  rating?: unknown;
  notes?: unknown;
};

/** A cooking timer as stored on its step (the step is implied by the instruction row). */
type StoredTimer = {
  /** Suggested duration; the lower bound of a range such as "20-25 minutes". */
  seconds: number;
  /** Upper bound of a range. */
  maxSeconds?: number;
  /** The phrase the timer was detected from, e.g. "20 minutes"; absent for timers added by hand. */
  text?: string;
  label?: string;
};

/** A cooking timer in the API: `step` is the 0-based index into `instructions`. */
export type RecipeTimer = StoredTimer & { step: number };

export const MAX_TIMER_SECONDS = 48 * 60 * 60;
const MAX_TIMERS_PER_STEP = 10;
const MAX_TIMER_TEXT = 100;
const MAX_NOTES = 10_000;

function normalizeTimerSeconds(value: unknown): number | null {
  const parsed = toOptionalNumber(value);
  if (parsed === null) return null;
  const rounded = Math.round(parsed);
  return rounded > 0 && rounded <= MAX_TIMER_SECONDS ? rounded : null;
}

function normalizeTimerText(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const text = value.replace(/\s+/g, ' ').trim().slice(0, MAX_TIMER_TEXT);
  return text || undefined;
}

/**
 * Timers per kept step, or null when the payload has none (older clients and imports),
 * in which case the app detects them from the instruction text. `keptSteps` maps the
 * index of each step in the payload to its index once empty steps are dropped.
 */
function normalizeTimers(value: unknown, keptSteps: Map<number, number>, stepCount: number): StoredTimer[][] | null {
  if (!Array.isArray(value)) return null;
  const perStep: StoredTimer[][] = Array.from({ length: stepCount }, () => []);
  for (const raw of value) {
    if (typeof raw !== 'object' || raw === null) continue;
    const entry = raw as Record<string, unknown>;
    const step = typeof entry.step === 'number' ? keptSteps.get(entry.step) : undefined;
    const seconds = normalizeTimerSeconds(entry.seconds);
    if (step === undefined || seconds === null || perStep[step].length >= MAX_TIMERS_PER_STEP) continue;
    const maxSeconds = normalizeTimerSeconds(entry.maxSeconds);
    const text = normalizeTimerText(entry.text);
    const label = normalizeTimerText(entry.label);
    perStep[step].push({
      seconds,
      ...(maxSeconds !== null && maxSeconds > seconds ? { maxSeconds } : {}),
      ...(text ? { text } : {}),
      ...(label ? { label } : {}),
    });
  }
  return perStep;
}

function parseStoredTimers(value: string | null | undefined): StoredTimer[] | null {
  if (value == null) return null;
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? (parsed as StoredTimer[]) : [];
  } catch {
    return [];
  }
}

/** Flattens the per-step timers of a recipe; undefined while none were ever stored. */
function presentTimers(rows: InstructionRow[]): RecipeTimer[] | undefined {
  const perStep = rows.map((row) => parseStoredTimers(row.timers));
  if (perStep.every((timers) => timers === null)) return undefined;
  return perStep.flatMap((timers, step) => (timers ?? []).map((timer) => ({ step, ...timer })));
}

/** The owner's 1-5 star rating, otherwise null. */
function normalizeRating(value: unknown): number | null {
  const parsed = toOptionalNumber(value);
  if (parsed === null) return null;
  const rounded = Math.round(parsed);
  return rounded >= 1 && rounded <= 5 ? rounded : null;
}

function normalizeNotes(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const notes = value.replace(/\r\n?/g, '\n').trim().slice(0, MAX_NOTES);
  return notes || null;
}

const MAX_SERVED_WITH = 20;
const MAX_LINK_TITLE = 200;

/** A stored "serve with" entry: another recipe of the same user, or an external page. */
type StoredServedWith = { recipeId: string } | { url: string; title: string };
/**
 * A "serve with" entry before ownership is checked. `recipeTitle` points at a recipe by
 * its title, which is how exported files refer to each other (ids differ per install).
 */
type ServedWithInput = StoredServedWith | { recipeTitle: string };

/** The API shape: recipe links carry the linked recipe's current title. */
export type ServedWithLink = { recipeId: string; title: string } | { url: string; title: string };

function normalizeServedWith(value: unknown): ServedWithInput[] {
  if (!Array.isArray(value)) return [];
  const links: ServedWithInput[] = [];
  for (const item of value) {
    if (links.length >= MAX_SERVED_WITH) break;
    if (typeof item !== 'object' || item === null) continue;
    const { recipeId, recipe, url, title } = item as Record<string, unknown>;
    if (typeof recipeId === 'string' && recipeId.trim() !== '') {
      links.push({ recipeId: recipeId.trim() });
    } else if (typeof recipe === 'string' && recipe.trim() !== '') {
      links.push({ recipeTitle: recipe.trim() });
    } else {
      const address = normalizeSourceUrl(url);
      if (!address) continue;
      const label = typeof title === 'string' ? title.trim().slice(0, MAX_LINK_TITLE) : '';
      links.push({ url: address, title: label || address });
    }
  }
  return links;
}

/**
 * Keeps only links the user may follow: recipes they own (never the recipe itself) and
 * external pages, without duplicates. `batch` resolves titles among recipes imported
 * together before falling back to the user's existing recipes.
 */
function resolveServedWith(
  db: Database,
  userId: string,
  selfId: string,
  links: ServedWithInput[],
  batch?: Map<string, string>
): string | null {
  const byTitle = db.prepare(
    `SELECT id FROM recipes
     WHERE title = ? COLLATE NOCASE
       AND (user_id = ? OR user_id IS NULL OR user_id = '')
     ORDER BY updated_at DESC
     LIMIT 1`
  );
  const stored: StoredServedWith[] = [];
  const seen = new Set<string>();
  for (const link of links) {
    let entry: StoredServedWith | null = null;
    if ('url' in link) {
      entry = link;
    } else {
      const id =
        'recipeId' in link
          ? findOwnedRecipeId(db, link.recipeId, userId)
          : batch?.get(link.recipeTitle.toLowerCase()) ??
            (byTitle.get(link.recipeTitle, userId) as { id: string } | undefined)?.id ??
            null;
      if (id && id !== selfId) entry = { recipeId: id };
    }
    if (!entry) continue;
    const key = 'url' in entry ? `url:${entry.url}` : `recipe:${entry.recipeId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    stored.push(entry);
  }
  return stored.length > 0 ? JSON.stringify(stored) : null;
}

function parseServedWith(value: string | null | undefined): StoredServedWith[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    return Array.isArray(parsed) ? (parsed as StoredServedWith[]) : [];
  } catch {
    return [];
  }
}

/**
 * Turns the stored links of each row into the API shape. Linked recipes are looked up
 * fresh so renamed recipes show their new title and deleted ones simply drop out; only
 * recipes of the same owner are ever revealed.
 */
function presentServedWith(
  db: Database,
  rows: Pick<RecipeRow, 'id' | 'user_id' | 'served_with'>[]
): Map<string, ServedWithLink[]> {
  const storedByRow = new Map(rows.map((row) => [row.id, parseServedWith(row.served_with)]));
  const linkedIds = [
    ...new Set(
      [...storedByRow.values()].flatMap((links) =>
        links.flatMap((link) => ('recipeId' in link && typeof link.recipeId === 'string' ? [link.recipeId] : []))
      )
    ),
  ];
  const linked = new Map<string, { title: string; user_id: string | null }>();
  if (linkedIds.length > 0) {
    const placeholders = linkedIds.map(() => '?').join(',');
    const linkedRows = db
      .prepare(`SELECT id, title, user_id FROM recipes WHERE id IN (${placeholders})`)
      .all(...linkedIds) as { id: string; title: string; user_id: string | null }[];
    for (const row of linkedRows) linked.set(row.id, row);
  }

  const sameOwner = (a: string | null, b: string | null) => !a || !b || a === b;
  const result = new Map<string, ServedWithLink[]>();
  for (const row of rows) {
    const links: ServedWithLink[] = [];
    for (const link of storedByRow.get(row.id) ?? []) {
      if ('recipeId' in link) {
        const target = linked.get(link.recipeId);
        if (target && sameOwner(target.user_id, row.user_id)) {
          links.push({ recipeId: link.recipeId, title: target.title });
        }
      } else if (typeof link.url === 'string') {
        links.push({ url: link.url, title: link.title || link.url });
      }
    }
    result.set(row.id, links);
  }
  return result;
}

type NormalizedRecipe = {
  title: string;
  description: string | null;
  prepTime: number | null;
  cookTime: number | null;
  servings: number | null;
  /** Kilocalories of one serving. */
  calories: number | null;
  tags: string | null;
  /** The same tags before JSON encoding, used to feed the autocomplete catalog. */
  tagList: string[];
  videoUrl: string | null;
  sourceUrl: string | null;
  /** Who published the source, e.g. a YouTube channel; only kept together with a source link. */
  sourceName: string | null;
  imageUrl: string | null;
  ingredients: { name: string; amount: number; unit: string }[];
  instructions: string[];
  /** Timers of each step in `instructions`, or null when the recipe has no timer definitions. */
  stepTimers: StoredTimer[][] | null;
  rating: number | null;
  notes: string | null;
  servedWith: ServedWithInput[];
};

/** Accepts only YouTube links so the detail page can safely embed them. */
function normalizeVideoUrl(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return null;

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;

  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  const isYouTube =
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com' ||
    host === 'youtube-nocookie.com' ||
    host === 'youtu.be';

  return isYouTube ? raw : null;
}

/** Where an imported recipe came from. Only http(s) links are kept. */
function normalizeSourceUrl(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return null;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

const MAX_SOURCE_NAME = 200;

function normalizeSourceName(value: unknown, sourceUrl: string | null): string | null {
  if (!sourceUrl || typeof value !== 'string') return null;
  const name = value.replace(/\s+/g, ' ').trim().slice(0, MAX_SOURCE_NAME);
  return name || null;
}

/**
 * A recipe photo is either an uploaded image (`/api/images/<id>`) or an http(s) address
 * taken from the page a recipe was imported from.
 */
function normalizeImageUrl(value: unknown): string | null {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return null;

  if (imageIdFromUrl(raw)) return raw;

  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

function toOptionalNumber(value: unknown): number | null {  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim() !== '') {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

export const MAX_SERVING_CALORIES = 20_000;

/** Kilocalories of one serving: a whole, positive and plausible number, otherwise null. */
export function normalizeCalories(value: unknown): number | null {
  const parsed = toOptionalNumber(value);
  if (parsed === null) return null;
  const rounded = Math.round(parsed);
  return rounded > 0 && rounded <= MAX_SERVING_CALORIES ? rounded : null;
}

/** Validates/normalizes an untrusted recipe payload (create or import). */
function normalizeRecipeInput(raw: RecipeInput): NormalizedRecipe | null {
  const title = typeof raw?.title === 'string' ? raw.title.trim() : '';
  if (!title) return null;

  const description = typeof raw.description === 'string' ? raw.description.trim() : '';

  const tags = Array.isArray(raw.tags)
    ? raw.tags.filter((t): t is string => typeof t === 'string' && t.trim() !== '').map((t) => t.trim())
    : [];

  const ingredients = Array.isArray(raw.ingredients)
    ? raw.ingredients
        .filter((ing): ing is Record<string, unknown> => typeof ing === 'object' && ing !== null)
        .map((ing) => ({
          name: typeof ing.name === 'string' ? ing.name.trim() : '',
          amount: toOptionalNumber(ing.amount) ?? 0,
          unit: typeof ing.unit === 'string' ? ing.unit.trim() : '',
        }))
        .filter((ing) => ing.name !== '')
    : [];

  const instructions: string[] = [];
  const keptSteps = new Map<number, number>();
  if (Array.isArray(raw.instructions)) {
    raw.instructions.forEach((step: unknown, index: number) => {
      const text = typeof step === 'string' ? step.trim() : '';
      if (!text) return;
      keptSteps.set(index, instructions.length);
      instructions.push(text);
    });
  }

  const sourceUrl = normalizeSourceUrl(raw.sourceUrl);
  return {
    title,
    description: description || null,
    prepTime: toOptionalNumber(raw.prepTime),
    cookTime: toOptionalNumber(raw.cookTime),
    servings: toOptionalNumber(raw.servings),
    calories: normalizeCalories(raw.calories),
    tags: tags.length > 0 ? JSON.stringify(tags) : null,
    tagList: tags,
    videoUrl: normalizeVideoUrl(raw.videoUrl),
    sourceUrl,
    sourceName: normalizeSourceName(raw.sourceName, sourceUrl),
    imageUrl: normalizeImageUrl(raw.imageUrl),
    ingredients,
    instructions,
    stepTimers: normalizeTimers(raw.timers, keptSteps, instructions.length),
    rating: normalizeRating(raw.rating),
    notes: normalizeNotes(raw.notes),
    servedWith: normalizeServedWith(raw.servedWith),
  };
}

function recipeInsertStatements(db: Database) {
  return {
    recipe: db.prepare(`
      INSERT INTO recipes (id, title, description, prep_time, cook_time, servings, calories, rating, notes, tags, video_url, source_url, source_name, image_url, served_with, user_id, created_at, updated_at)
      VALUES (@id, @title, @description, @prep_time, @cook_time, @servings, @calories, @rating, @notes, @tags, @video_url, @source_url, @source_name, @image_url, @served_with, @user_id, @created_at, @updated_at)
    `),
    ingredient: db.prepare(`
      INSERT INTO ingredients (id, recipe_id, name, amount, unit, position)
      VALUES (@id, @recipe_id, @name, @amount, @unit, @position)
    `),
    instruction: db.prepare(`
      INSERT INTO instructions (id, recipe_id, step_number, instruction, timers)
      VALUES (@id, @recipe_id, @step_number, @instruction, @timers)
    `),
  };
}

function insertInstructions(
  statement: ReturnType<typeof recipeInsertStatements>['instruction'],
  recipeId: string,
  recipe: NormalizedRecipe
): void {
  recipe.instructions.forEach((text, index) => {
    const timers = recipe.stepTimers?.[index];
    statement.run({
      id: generateRecipeId(),
      recipe_id: recipeId,
      step_number: index + 1,
      instruction: text,
      timers: timers ? JSON.stringify(timers) : null,
    });
  });
}

function insertIngredients(
  statement: ReturnType<typeof recipeInsertStatements>['ingredient'],
  recipeId: string,
  ingredients: NormalizedRecipe['ingredients']
): void {
  ingredients.forEach((ingredient, index) => {
    statement.run({
      id: generateRecipeId(),
      recipe_id: recipeId,
      ...ingredient,
      position: index,
    });
  });
}

/** Writes one normalized recipe. Caller is responsible for the surrounding transaction. */
function insertRecipe(
  db: Database,
  statements: ReturnType<typeof recipeInsertStatements>,
  userId: string,
  recipe: NormalizedRecipe
): string {
  const recipeId = generateRecipeId();
  const now = new Date().toISOString();

  statements.recipe.run({
    id: recipeId,
    title: recipe.title,
    description: recipe.description,
    prep_time: recipe.prepTime,
    cook_time: recipe.cookTime,
    servings: recipe.servings,
    calories: recipe.calories,
    rating: recipe.rating,
    notes: recipe.notes,
    tags: recipe.tags,
    video_url: recipe.videoUrl,
    source_url: recipe.sourceUrl,
    source_name: recipe.sourceName,
    image_url: recipe.imageUrl,
    served_with: resolveServedWith(db, userId, recipeId, recipe.servedWith),
    user_id: userId,
    created_at: now,
    updated_at: now,
  });

  insertIngredients(statements.ingredient, recipeId, recipe.ingredients);
  insertInstructions(statements.instruction, recipeId, recipe);

  rememberIngredientNames(db, userId, recipe.ingredients.map((ing) => ing.name));
  rememberTags(db, userId, recipe.tagList);
  rememberUnits(db, userId, recipe.ingredients.map((ing) => ing.unit));

  return recipeId;
}

/** Replaces a recipe's fields and its ingredient/instruction rows. */
function updateRecipe(
  db: Database,
  statements: ReturnType<typeof recipeInsertStatements>,
  userId: string,
  recipeId: string,
  recipe: NormalizedRecipe
): void {
  db.prepare(
    `UPDATE recipes
     SET title = @title,
         description = @description,
         prep_time = @prep_time,
         cook_time = @cook_time,
         servings = @servings,
         calories = @calories,
         rating = @rating,
         notes = @notes,
         tags = @tags,
         video_url = @video_url,
         source_url = @source_url,
         source_name = @source_name,
         image_url = @image_url,
         served_with = @served_with,
         user_id = @user_id,
         updated_at = @updated_at
     WHERE id = @id`
  ).run({
    id: recipeId,
    title: recipe.title,
    description: recipe.description,
    prep_time: recipe.prepTime,
    cook_time: recipe.cookTime,
    servings: recipe.servings,
    calories: recipe.calories,
    rating: recipe.rating,
    notes: recipe.notes,
    tags: recipe.tags,
    video_url: recipe.videoUrl,
    source_url: recipe.sourceUrl,
    source_name: recipe.sourceName,
    image_url: recipe.imageUrl,
    served_with: resolveServedWith(db, userId, recipeId, recipe.servedWith),
    // Claims ownership of legacy rows that had no user_id.
    user_id: userId,
    updated_at: new Date().toISOString(),
  });

  db.prepare('DELETE FROM ingredients WHERE recipe_id = ?').run(recipeId);
  db.prepare('DELETE FROM instructions WHERE recipe_id = ?').run(recipeId);

  insertIngredients(statements.ingredient, recipeId, recipe.ingredients);
  insertInstructions(statements.instruction, recipeId, recipe);

  rememberIngredientNames(db, userId, recipe.ingredients.map((ing) => ing.name));
  rememberTags(db, userId, recipe.tagList);
  rememberUnits(db, userId, recipe.ingredients.map((ing) => ing.unit));
}

/** Builds the API shape for a single recipe, including its ingredients and steps. */
export function loadRecipeDetail(db: Database, recipeId: string) {
  const row = db.prepare('SELECT * FROM recipes WHERE id = ?').get(recipeId) as
    | RecipeRow
    | undefined;
  if (!row) return null;

  const ingRows = db
    .prepare('SELECT * FROM ingredients WHERE recipe_id = ? ORDER BY position, rowid')
    .all(recipeId) as IngredientRow[];
  const instRows = db
    .prepare('SELECT * FROM instructions WHERE recipe_id = ? ORDER BY step_number')
    .all(recipeId) as InstructionRow[];

  return {
    id: row.id,
    title: row.title,
    description: row.description ?? undefined,
    ingredients: ingRows.map((ing) => ({
      id: ing.id,
      name: ing.name,
      amount: ing.amount,
      unit: ing.unit,
    })),
    instructions: instRows.map((i) => i.instruction),
    prepTime: row.prep_time ?? undefined,
    cookTime: row.cook_time ?? undefined,
    servings: row.servings ?? undefined,
    calories: row.calories ?? undefined,
    timers: presentTimers(instRows),
    rating: row.rating ?? undefined,
    notes: row.notes ?? undefined,
    tags: parseTags(row.tags),
    videoUrl: row.video_url ?? undefined,
    sourceUrl: row.source_url ?? undefined,
    sourceName: row.source_name ?? undefined,
    imageUrl: row.image_url ?? undefined,
    servedWith: optionalList(presentServedWith(db, [row]).get(row.id)),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function optionalList<T>(list: T[] | undefined): T[] | undefined {
  return list && list.length > 0 ? list : undefined;
}

/** Returns the recipe id if it exists and the user may modify it, otherwise null. */
export function findOwnedRecipeId(db: Database, id: string, userId: string): string | null {
  const row = db
    .prepare(
      `SELECT id FROM recipes
       WHERE id = ?
         AND (user_id = ? OR user_id IS NULL OR user_id = '')`
    )
    .get(id, userId) as { id: string } | undefined;
  return row?.id ?? null;
}

router.get('/', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const db = getDatabase() as Database;
  // Include legacy rows (NULL / empty user_id) so older DBs still list + delete correctly.
  const recipes = db
    .prepare(
      `SELECT * FROM recipes
       WHERE user_id = ? OR user_id IS NULL OR user_id = ''
       ORDER BY updated_at DESC`
    )
    .all(userId) as RecipeRow[];

  return res.json({ success: true, data: toRecipeSummaries(db, recipes) });
});

/** Maps recipe rows to the list response, pulling ingredients/steps in two queries. */
export function toRecipeSummaries(db: Database, recipes: RecipeRow[]) {
  if (recipes.length === 0) return [];

  const ids = recipes.map((r) => r.id);
  const placeholders = ids.map(() => '?').join(',');

  const ingredientRows = db
    .prepare(`SELECT * FROM ingredients WHERE recipe_id IN (${placeholders}) ORDER BY recipe_id, position, rowid`)
    .all(...ids) as IngredientRow[];

  const instructionRows = db
    .prepare(
      `SELECT * FROM instructions WHERE recipe_id IN (${placeholders}) ORDER BY recipe_id, step_number`
    )
    .all(...ids) as InstructionRow[];

  const ingredientsByRecipe = new Map<string, IngredientRow[]>();
  for (const row of ingredientRows) {
    const list = ingredientsByRecipe.get(row.recipe_id) ?? [];
    list.push(row);
    ingredientsByRecipe.set(row.recipe_id, list);
  }

  const instructionsByRecipe = new Map<string, InstructionRow[]>();
  for (const row of instructionRows) {
    const list = instructionsByRecipe.get(row.recipe_id) ?? [];
    list.push(row);
    instructionsByRecipe.set(row.recipe_id, list);
  }

  const servedWithByRecipe = presentServedWith(db, recipes);

  const data = recipes.map((r) => {
    const ings = ingredientsByRecipe.get(r.id) ?? [];
    const insts = (instructionsByRecipe.get(r.id) ?? []).sort((a, b) => a.step_number - b.step_number);
    return {
      id: r.id,
      title: r.title,
      description: r.description ?? undefined,
      ingredients: ings.map((ing) => ({
        id: ing.id,
        name: ing.name,
        amount: ing.amount,
        unit: ing.unit,
      })),
      instructions: insts.map((i) => i.instruction),
      prepTime: r.prep_time ?? undefined,
      cookTime: r.cook_time ?? undefined,
      servings: r.servings ?? undefined,
      calories: r.calories ?? undefined,
      timers: presentTimers(insts),
      rating: r.rating ?? undefined,
      notes: r.notes ?? undefined,
      tags: parseTags(r.tags),
      videoUrl: r.video_url ?? undefined,
      sourceUrl: r.source_url ?? undefined,
      sourceName: r.source_name ?? undefined,
      imageUrl: r.image_url ?? undefined,
      servedWith: optionalList(servedWithByRecipe.get(r.id)),
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });

  return data;
}

/** Saves an untrusted recipe payload for a user. Returns the new id, or null if invalid. */
export function createRecipeForUser(db: Database, userId: string, raw: RecipeInput): string | null {
  const normalized = normalizeRecipeInput(raw);
  if (!normalized) return null;

  const statements = recipeInsertStatements(db);
  return db.transaction(() => insertRecipe(db, statements, userId, normalized))();
}

router.get('/:id', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!id) {
    return res.status(400).json({ success: false, error: 'Invalid recipe id' });
  }

  const db = getDatabase() as Database;
  // Include legacy rows (NULL / empty user_id) so older DBs stay readable.
  const ownedId = findOwnedRecipeId(db, id, userId);
  if (!ownedId) {
    return res.status(404).json({ success: false, error: 'Recipe not found' });
  }

  return res.json({ success: true, data: loadRecipeDetail(db, ownedId) });
});

router.post('/', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const body = req.body as RecipeInput;
  const normalized = normalizeRecipeInput(body);
  if (!normalized) {
    return res.status(400).json({ success: false, error: 'Title is required' });
  }

  const db = getDatabase() as Database;
  const statements = recipeInsertStatements(db);

  let recipeId: string;
  try {
    recipeId = db.transaction(() => insertRecipe(db, statements, userId, normalized))();
  } catch (e) {
    reportError(e, 'Failed to save recipe');
    return res.status(500).json({ success: false, error: 'Failed to save recipe' });
  }

  return res.status(201).json({ success: true, data: loadRecipeDetail(db, recipeId) });
});

const MAX_IMPORT_RECIPES = 500;

/** Per-user throttle: importing hits third-party sites, so keep it modest. */
const urlImportHits = new Map<string, number[]>();
const URL_IMPORT_WINDOW_MS = 60_000;
const URL_IMPORT_LIMIT = 10;
/** Every photo import is a paid model call with a large image, so it is throttled harder. */
const photoImportHits = new Map<string, number[]>();
const PHOTO_IMPORT_LIMIT = 5;
/** A photo search is a paid web search plus several third-party page fetches. */
const imageSearchHits = new Map<string, number[]>();
const IMAGE_SEARCH_LIMIT = 5;
/** Each calorie estimate is a small paid model call. */
const calorieEstimateHits = new Map<string, number[]>();
const CALORIE_ESTIMATE_LIMIT = 10;

function hostOfUrl(url: string): string | undefined {
  try {
    return new URL(url).hostname;
  } catch {
    return undefined;
  }
}

function withinLimit(hits: Map<string, number[]>, userId: string, limit: number): boolean {
  const now = Date.now();
  const recent = (hits.get(userId) ?? []).filter((at) => now - at < URL_IMPORT_WINDOW_MS);
  if (recent.length >= limit) {
    hits.set(userId, recent);
    return false;
  }
  recent.push(now);
  hits.set(userId, recent);
  return true;
}

function urlImportAllowed(userId: string): boolean {
  return withinLimit(urlImportHits, userId, URL_IMPORT_LIMIT);
}

/**
 * Converts a recipe page into a draft. Nothing is saved: the user reviews and
 * corrects the result in the normal recipe form before it becomes a recipe.
 */
router.post('/from-url', async (req, res) => {
  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const url = typeof req.body?.url === 'string' ? req.body.url.trim() : '';
  if (!url) {
    return res.status(400).json({ success: false, error: 'Missing url', code: 'missing_url' });
  }

  if (!urlImportAllowed(userId)) {
    logger.warn('recipe_import.rate_limited', { host: hostOfUrl(url) });
    return res.status(429).json({
      success: false,
      error: 'Too many imports in a short time. Try again in a minute.',
      code: 'rate_limited',
    });
  }

  const youTube = youTubeImporter();
  if (youTube.canImport(url)) return importFromYouTube(req.body, res, userId, url, youTube);

  try {
    // Users without the entitlement get the regular import: no AI, no retry offer.
    const retryEntitled = canUseAiFeature(userId, 'url_import_retry');
    const forceAi = req.body?.forceAi === true && retryEntitled;
    const configuredExtractor = recipeAiExtractor() ?? undefined;
    const aiExtractor =
      forceAi || canUseAiFeature(userId, 'url_import_fallback') ? configuredExtractor : undefined;
    const { draft, method, aiUsed } = await importRecipe(url, { aiExtractor, forceAi });
    // `aiAvailable` lets the dialog offer "Import again with AI" for a disappointing result.
    const aiAvailable = Boolean(configuredExtractor) && retryEntitled;
    return res.json({ success: true, data: draft, meta: { method, aiUsed, aiAvailable } });
  } catch (e) {
    if (isImportError(e)) {
      return res.status(e.status).json({ success: false, error: e.message, code: e.code });
    }
    // Already logged and reported by importRecipe.
    return res
      .status(500)
      .json({ success: false, error: 'Failed to import the recipe', code: 'unknown' });
  }
});

/** A saved recipe of the user that already holds this video, to warn about a duplicate import. */
function findSavedVideoRecipe(userId: string, videoId: string): { id: string; title: string } | null {
  if (!isDbAvailable()) return null;
  const rows = getDatabase()
    .prepare(
      `SELECT id, title, video_url, source_url FROM recipes
       WHERE (user_id = ? OR user_id IS NULL OR user_id = '')
         AND (instr(video_url, ?) > 0 OR instr(source_url, ?) > 0)
       ORDER BY updated_at DESC`
    )
    .all(userId, videoId, videoId) as Pick<RecipeRow, 'id' | 'title' | 'video_url' | 'source_url'>[];
  const match = rows.find((row) =>
    [row.video_url, row.source_url].some((link) => link && youTubeVideoId(link) === videoId)
  );
  return match ? { id: match.id, title: match.title } : null;
}

/** A second tap (or a shared link opened twice) joins the import already running. */
const youTubeImportsInFlight = new Map<string, Promise<YouTubeImportResult>>();

/**
 * YouTube links: a recipe page linked in the description is imported without AI; otherwise
 * the first answer asks the user to confirm the AI step and its credit cost, and only a
 * request with `useAi: true` runs it. Nothing is saved either way.
 */
async function importFromYouTube(
  body: Record<string, unknown> | undefined,
  res: Response,
  userId: string,
  url: string,
  importer: YouTubeImporter
) {
  const aiAvailable = canUseAiFeature(userId, 'youtube_import') && Boolean(recipeAi().provider);
  const useAi = body?.useAi === true && aiAvailable;
  const videoId = youTubeVideoId(url);
  const aiCredits = AI_CREDIT_COST.youtube_import;

  try {
    const key = `${userId}|${videoId ?? url}|${useAi}`;
    let pending = youTubeImportsInFlight.get(key);
    if (!pending) {
      pending = importer.import(url, { useAi, aiAvailable }).finally(() => youTubeImportsInFlight.delete(key));
      youTubeImportsInFlight.set(key, pending);
    }
    const result = await pending;
    const duplicate = videoId ? findSavedVideoRecipe(userId, videoId) : null;
    const common = { source: 'youtube', video: result.video, ...(duplicate ? { duplicate } : {}) };

    if (result.kind === 'ai_confirmation_required') {
      return res.json({ success: true, data: null, meta: { ...common, aiConfirmationRequired: true, aiCredits } });
    }
    if (result.aiUsed) {
      // Credits are only spent once the AI produced a recipe.
      logger.info('ai_credits.used', { feature: 'youtube_import', credits: aiCredits });
    }
    return res.json({
      success: true,
      data: result.draft,
      meta: {
        ...common,
        method: result.method,
        aiUsed: result.aiUsed,
        aiAvailable: false,
        aiCredits: result.aiUsed ? aiCredits : 0,
        missing: result.missing,
        recipePageUrl: result.recipePageUrl,
      },
    });
  } catch (e) {
    if (isImportError(e)) {
      return res.status(e.status).json({ success: false, error: e.message, code: e.code });
    }
    reportError(e, 'recipe_import.failed', { source: 'youtube', code: 'unknown' });
    return res
      .status(500)
      .json({ success: false, error: 'Failed to import the recipe', code: 'unknown' });
  }
}

const PHOTO_TYPES: AiImage['mimeType'][] = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
/** The app shrinks photos before sending them; this leaves room for an unshrunk phone photo. */
export const MAX_RECIPE_PHOTO_BYTES = 10 * 1024 * 1024;

/**
 * AI feature `photo_import`: reads a photo of a printed recipe (e.g. a cookbook page) and
 * returns a draft for the user to review. The body is the raw image, as for photo uploads.
 * Nothing is saved, and the photo is not kept.
 */
router.post(
  '/from-photo',
  raw({ type: () => true, limit: MAX_RECIPE_PHOTO_BYTES }),
  async (req, res) => {
    const userId = requireRecipeUser(req, res);
    if (!userId) return;

    if (!canUseAiFeature(userId, 'photo_import')) {
      return res.status(403).json({
        success: false,
        error: 'Reading recipe photos is not included in your plan',
        code: 'ai_not_entitled',
      });
    }

    const mimeType = (req.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
    const type = PHOTO_TYPES.find((candidate) => candidate === mimeType);
    if (!type) {
      return res
        .status(415)
        .json({ success: false, error: 'Unsupported image type', code: 'unsupported_type' });
    }
    const data = Buffer.isBuffer(req.body) ? req.body : null;
    if (!data || data.length === 0) {
      return res.status(400).json({ success: false, error: 'Empty image', code: 'empty' });
    }

    if (!withinLimit(photoImportHits, userId, PHOTO_IMPORT_LIMIT)) {
      logger.warn('recipe_photo_import.rate_limited', { bytes: data.length });
      return res.status(429).json({
        success: false,
        error: 'Too many photos in a short time. Try again in a minute.',
        code: 'rate_limited',
      });
    }

    try {
      const draft = await importRecipeFromPhoto({ mimeType: type, data }, recipeAi().provider);
      return res.json({ success: true, data: draft, meta: { method: 'ai', aiUsed: true } });
    } catch (e) {
      if (isImportError(e)) {
        return res.status(e.status).json({ success: false, error: e.message, code: e.code });
      }
      // Already logged and reported by importRecipeFromPhoto.
      return res
        .status(500)
        .json({ success: false, error: 'Failed to read the photo', code: 'unknown' });
    }
  }
);

const MAX_SEARCH_TITLE = 200;
const MAX_SEARCH_DESCRIPTION = 500;
const MAX_SEARCH_INGREDIENTS = 15;
const MAX_SEARCH_INGREDIENT_LENGTH = 80;

const searchText = (value: unknown, max: number) =>
  typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '';

/**
 * AI feature `image_search`: suggests existing photos for a recipe without a picture -
 * the photo of its source page plus photos on pages the AI's web search finds for the
 * dish. Nothing is saved or generated; the user picks one and saves it as a photo link.
 * Users without the entitlement still get the source page's photo.
 */
router.post('/image-suggestions', async (req, res) => {
  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const title = searchText(req.body?.title, MAX_SEARCH_TITLE);
  if (!title) {
    return res.status(400).json({ success: false, error: 'Missing title', code: 'missing_title' });
  }
  const description = searchText(req.body?.description, MAX_SEARCH_DESCRIPTION) || undefined;
  const ingredients = (Array.isArray(req.body?.ingredients) ? (req.body.ingredients as unknown[]) : [])
    .map((name) => searchText(name, MAX_SEARCH_INGREDIENT_LENGTH))
    .filter(Boolean)
    .slice(0, MAX_SEARCH_INGREDIENTS);
  const sourceUrl = normalizeSourceUrl(req.body?.sourceUrl) ?? undefined;

  const entitled = canUseAiFeature(userId, 'image_search');
  if (!entitled && !sourceUrl) {
    return res.status(403).json({
      success: false,
      error: 'Searching photos with AI is not included in your plan',
      code: 'ai_not_entitled',
    });
  }

  if (!withinLimit(imageSearchHits, userId, IMAGE_SEARCH_LIMIT)) {
    logger.warn('recipe_image_search.rate_limited', { hasSourceUrl: Boolean(sourceUrl) });
    return res.status(429).json({
      success: false,
      error: 'Too many photo searches in a short time. Try again in a minute.',
      code: 'rate_limited',
    });
  }

  try {
    const { candidates, aiUsed } = await findRecipeImages(
      { title, description, ingredients, sourceUrl },
      entitled ? recipeAi().provider : null
    );
    return res.json({ success: true, data: { candidates }, meta: { aiUsed } });
  } catch (e) {
    if (isImportError(e)) {
      return res.status(e.status).json({ success: false, error: e.message, code: e.code });
    }
    // Already logged and reported by findRecipeImages.
    return res
      .status(500)
      .json({ success: false, error: 'Failed to search for photos', code: 'unknown' });
  }
});

const MAX_ESTIMATE_INGREDIENTS = 100;
const MAX_ESTIMATE_LINE = 200;

/** "200 g flour" - the line the model reads for one ingredient. */
function ingredientLine(ingredient: { name: string; amount: number; unit: string }): string {
  const amount = ingredient.amount > 0 ? String(ingredient.amount) : '';
  return [amount, ingredient.unit, ingredient.name]
    .filter(Boolean)
    .join(' ')
    .slice(0, MAX_ESTIMATE_LINE);
}

/**
 * AI feature `calorie_estimate`: estimates the kilocalories of one serving from the
 * ingredients. With `{ recipeId }` the user's saved recipe is estimated and the result is
 * stored on it; with a draft (`{ title, servings, ingredients }`, e.g. from the recipe
 * form) only the estimate is returned and nothing is saved.
 */
router.post('/calorie-estimate', async (req, res) => {
  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  if (!canUseAiFeature(userId, 'calorie_estimate')) {
    return res.status(403).json({
      success: false,
      error: 'Counting calories with AI is not included in your plan',
      code: 'ai_not_entitled',
    });
  }

  const db = getDatabase();
  const recipeId = typeof req.body?.recipeId === 'string' ? req.body.recipeId.trim() : '';
  let savedId: string | null = null;
  let recipe: NormalizedRecipe | null;
  if (recipeId) {
    savedId = findOwnedRecipeId(db, recipeId, userId);
    const detail = savedId ? loadRecipeDetail(db, savedId) : null;
    if (!detail) {
      return res.status(404).json({ success: false, error: 'Recipe not found', code: 'not_found' });
    }
    recipe = normalizeRecipeInput(detail);
  } else {
    recipe = normalizeRecipeInput(req.body ?? {});
  }

  const ingredients = (recipe?.ingredients ?? [])
    .slice(0, MAX_ESTIMATE_INGREDIENTS)
    .map(ingredientLine);
  if (!recipe || ingredients.length === 0) {
    return res.status(400).json({
      success: false,
      error: 'Add the ingredients first so the calories can be counted',
      code: 'missing_ingredients',
    });
  }

  const provider = recipeAi().provider;
  if (!provider) {
    return res.status(503).json({
      success: false,
      error: 'Counting calories is not available right now. Please try again later.',
      code: 'ai_unavailable',
    });
  }

  if (!withinLimit(calorieEstimateHits, userId, CALORIE_ESTIMATE_LIMIT)) {
    logger.warn('calorie_estimate.rate_limited', { saved: Boolean(savedId) });
    return res.status(429).json({
      success: false,
      error: 'Too many calorie counts in a short time. Try again in a minute.',
      code: 'rate_limited',
    });
  }

  const context = {
    saved: Boolean(savedId),
    ingredients: ingredients.length,
    provider: provider.name,
  };
  try {
    const statedServings =
      recipe.servings && recipe.servings > 0 ? Math.round(recipe.servings) : undefined;
    const { estimate, model, usage } = await provider.estimateCalories({
      title: recipe.title.slice(0, MAX_SEARCH_TITLE),
      servings: statedServings,
      ingredients,
    });
    const servings = statedServings ?? estimate.servings ?? 1;
    const caloriesPerServing =
      estimate.totalCalories === null ? null : normalizeCalories(estimate.totalCalories / servings);
    if (caloriesPerServing === null) {
      logger.warn('calorie_estimate.no_estimate', { ...context, model, usage, estimate });
      return res.status(422).json({
        success: false,
        error: 'The calories of this recipe could not be estimated',
        code: 'no_estimate',
      });
    }

    if (savedId) {
      // Filling in calories is not an edit, so updated_at stays: the recipe keeps its place in
      // the newest-first list instead of jumping to the top.
      db.prepare('UPDATE recipes SET calories = ? WHERE id = ?').run(caloriesPerServing, savedId);
    }
    logger.info('calorie_estimate.succeeded', {
      ...context,
      model,
      usage,
      caloriesPerServing,
      servings,
    });
    return res.json({
      success: true,
      data: {
        caloriesPerServing,
        totalCalories: estimate.totalCalories,
        servings,
        recipe: savedId ? loadRecipeDetail(db, savedId) : undefined,
      },
    });
  } catch (e) {
    if (e instanceof AiProviderError) {
      logger.warn('calorie_estimate.failed', { ...context, code: e.code, details: e.details });
      const unreadable = e.code === 'invalid_output' || e.code === 'refused';
      return res.status(unreadable ? 422 : 503).json({
        success: false,
        error: unreadable
          ? 'The calories of this recipe could not be estimated'
          : 'Counting calories is not available right now. Please try again later.',
        code: unreadable ? 'no_estimate' : 'ai_unavailable',
      });
    }
    reportError(e, 'calorie_estimate.failed', { ...context, code: 'unknown' });
    return res
      .status(500)
      .json({ success: false, error: 'Failed to count the calories', code: 'unknown' });
  }
});

/** Bulk import. Accepts the export envelope `{ recipes: [...] }` or a bare array. */
router.post('/import', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const body = req.body as { recipes?: unknown } | unknown[];
  const rawRecipes = Array.isArray(body)
    ? body
    : Array.isArray((body as { recipes?: unknown })?.recipes)
      ? ((body as { recipes: unknown[] }).recipes)
      : null;

  if (!rawRecipes) {
    return res.status(400).json({
      success: false,
      error: 'Expected a JSON file containing a "recipes" array.',
    });
  }

  if (rawRecipes.length === 0) {
    return res.status(400).json({ success: false, error: 'The file contains no recipes.' });
  }

  if (rawRecipes.length > MAX_IMPORT_RECIPES) {
    return res.status(413).json({
      success: false,
      error: `Too many recipes in one import (max ${MAX_IMPORT_RECIPES}).`,
    });
  }

  const normalized: NormalizedRecipe[] = [];
  let skipped = 0;
  for (const raw of rawRecipes) {
    const recipe =
      typeof raw === 'object' && raw !== null ? normalizeRecipeInput(raw as RecipeInput) : null;
    if (recipe) {
      normalized.push(recipe);
    } else {
      skipped += 1;
    }
  }

  if (normalized.length === 0) {
    return res.status(400).json({
      success: false,
      error: 'No valid recipes found. Each recipe needs at least a title.',
    });
  }

  const db = getDatabase() as Database;
  const statements = recipeInsertStatements(db);

  try {
    // All-or-nothing: a partially applied import would be confusing to undo.
    db.transaction(() => {
      // Links point at recipes by title, possibly ones later in the same file, so every
      // recipe is written first and the links are resolved once all of them exist.
      const inserted = normalized.map((recipe) => ({
        recipe,
        id: insertRecipe(db, statements, userId, { ...recipe, servedWith: [] }),
      }));
      const batch = new Map<string, string>();
      for (const { recipe, id } of inserted) {
        const key = recipe.title.toLowerCase();
        if (!batch.has(key)) batch.set(key, id);
      }
      const setServedWith = db.prepare('UPDATE recipes SET served_with = ? WHERE id = ?');
      for (const { recipe, id } of inserted) {
        if (recipe.servedWith.length === 0) continue;
        setServedWith.run(resolveServedWith(db, userId, id, recipe.servedWith, batch), id);
      }
    })();
  } catch (e) {
    reportError(e, 'Failed to import recipes');
    return res.status(500).json({ success: false, error: 'Failed to import recipes' });
  }

  return res.status(201).json({
    success: true,
    data: { imported: normalized.length, skipped },
  });
});

router.put('/:id', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!id) {
    return res.status(400).json({ success: false, error: 'Invalid recipe id' });
  }

  const normalized = normalizeRecipeInput(req.body as RecipeInput);
  if (!normalized) {
    return res.status(400).json({ success: false, error: 'Title is required' });
  }

  const db = getDatabase() as Database;
  const ownedId = findOwnedRecipeId(db, id, userId);
  if (!ownedId) {
    return res.status(404).json({ success: false, error: 'Recipe not found' });
  }

  const statements = recipeInsertStatements(db);
  const previousImage = (
    db.prepare('SELECT image_url FROM recipes WHERE id = ?').get(ownedId) as
      | { image_url: string | null }
      | undefined
  )?.image_url;

  try {
    db.transaction(() => updateRecipe(db, statements, userId, ownedId, normalized))();
    if (previousImage && previousImage !== normalized.imageUrl) {
      deleteUnusedImage(db, previousImage);
    }
  } catch (e) {
    reportError(e, 'Failed to update recipe');
    return res.status(500).json({ success: false, error: 'Failed to update recipe' });
  }

  return res.json({ success: true, data: loadRecipeDetail(db, ownedId) });
});

router.delete('/:id', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const id = typeof req.params.id === 'string' ? req.params.id.trim() : '';
  if (!id) {
    return res.status(400).json({ success: false, error: 'Invalid recipe id' });
  }

  const db = getDatabase() as Database;
  const existing = db.prepare('SELECT image_url FROM recipes WHERE id = ?').get(id) as
    | { image_url: string | null }
    | undefined;
  const result = db
    .prepare(
      `DELETE FROM recipes
       WHERE id = ?
         AND (user_id = ? OR user_id IS NULL OR user_id = '')`
    )
    .run(id, userId);

  if (result.changes === 0) {
    return res.status(404).json({ success: false, error: 'Recipe not found' });
  }

  deleteUnusedImage(db, existing?.image_url);

  return res.json({ success: true });
});

const MAX_BULK_DELETE = 500;

/**
 * Deletes several recipes at once. Uses POST because request bodies on DELETE are not
 * reliably forwarded. Ids the user does not own (or that are already gone) are reported
 * back as `notFound` rather than failing the whole request.
 */
router.post('/bulk-delete', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const rawIds: unknown = req.body?.ids;
  if (!Array.isArray(rawIds)) {
    return res.status(400).json({ success: false, error: 'Expected an "ids" array' });
  }

  const ids = [
    ...new Set(
      rawIds
        .filter((id): id is string => typeof id === 'string')
        .map((id) => id.trim())
        .filter(Boolean)
    ),
  ];
  if (ids.length === 0) {
    return res.status(400).json({ success: false, error: 'No recipes selected' });
  }
  if (ids.length > MAX_BULK_DELETE) {
    return res.status(413).json({
      success: false,
      error: `Too many recipes in one request (max ${MAX_BULK_DELETE}).`,
    });
  }

  const db = getDatabase() as Database;
  const findOwned = db.prepare(
    `SELECT image_url FROM recipes
     WHERE id = ?
       AND (user_id = ? OR user_id IS NULL OR user_id = '')`
  );
  const remove = db.prepare('DELETE FROM recipes WHERE id = ?');
  const deleted: string[] = [];
  const images: (string | null)[] = [];

  try {
    db.transaction(() => {
      for (const id of ids) {
        const row = findOwned.get(id, userId) as { image_url: string | null } | undefined;
        if (!row) continue;
        remove.run(id);
        deleted.push(id);
        images.push(row.image_url);
      }
    })();
    for (const image of new Set(images)) deleteUnusedImage(db, image);
  } catch (e) {
    reportError(e, 'Failed to delete recipes', { count: ids.length });
    return res.status(500).json({ success: false, error: 'Failed to delete recipes' });
  }

  const deletedSet = new Set(deleted);
  return res.json({
    success: true,
    data: { deleted, notFound: ids.filter((id) => !deletedSet.has(id)) },
  });
});

export default router;
