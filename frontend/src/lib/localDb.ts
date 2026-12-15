'use client';

import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { RecipeTimer } from './durations';

/**
 * The on-device recipe database (IndexedDB), one database per signed-in user.
 *
 * Pages read from here first and only then refresh from the server, so recipes
 * show up instantly and keep working with no connection. Changes made offline
 * are stored here straight away and queued in the `outbox`, which
 * `recipeSync.ts` delivers to the server later.
 */

export type LocalIngredient = { id: string; name: string; amount: number; unit: string };

/** A "serve with" link: another recipe of the user, or an external page. */
export type ServedWithLink = { recipeId: string; title: string } | { url: string; title: string };

export type LocalRecipe = {
  id: string;
  title: string;
  description?: string;
  ingredients?: LocalIngredient[];
  instructions?: string[];
  prepTime?: number;
  cookTime?: number;
  servings?: number;
  /** Kilocalories of one serving. */
  calories?: number;
  /** Cooking timers of the steps; undefined until saved, then they are detected from the text. */
  timers?: RecipeTimer[];
  /** The owner's own 1-5 star rating. */
  rating?: number;
  /** The owner's personal cooking notes. */
  notes?: string;
  tags?: string[];
  videoUrl?: string;
  imageUrl?: string;
  sourceUrl?: string;
  /** Who published the source, e.g. the YouTube channel a recipe was imported from. */
  sourceName?: string;
  servedWith?: ServedWithLink[];
  createdAt?: string;
  updatedAt?: string;
  /** True while the device has a change for this recipe the server has not seen yet. */
  pending?: boolean;
};

/** The writable fields of a recipe, i.e. what the add/edit form produces. */
export type RecipeValues = {
  title: string;
  description?: string;
  ingredients: { name: string; amount: number; unit: string }[];
  instructions: string[];
  prepTime?: number;
  cookTime?: number;
  servings?: number;
  /** Kilocalories of one serving. */
  calories?: number;
  /** Cooking timers of the steps; undefined until saved, then they are detected from the text. */
  timers?: RecipeTimer[];
  /** The owner's own 1-5 star rating. */
  rating?: number;
  /** The owner's personal cooking notes. */
  notes?: string;
  tags?: string[];
  videoUrl?: string;
  imageUrl?: string;
  sourceUrl?: string;
  /** Who published the source, e.g. the YouTube channel a recipe was imported from. */
  sourceName?: string;
  servedWith?: ServedWithLink[];
};

/**
 * A change waiting for the server. There is at most one per recipe: editing a
 * recipe created offline just updates the queued `create`, and deleting it
 * drops the queue entry altogether. `editedAt` is when the user made the
 * change and decides last-write-wins conflicts during sync.
 */
export type OutboxOp =
  | { kind: 'create'; recipeId: string; values: RecipeValues; editedAt: string }
  | { kind: 'update'; recipeId: string; values: RecipeValues; editedAt: string }
  | { kind: 'delete'; recipeId: string; editedAt: string };

interface RecipeBookDb extends DBSchema {
  recipes: { key: string; value: LocalRecipe };
  kv: { key: string; value: unknown };
  outbox: { key: string; value: OutboxOp };
}

const DB_VERSION = 1;
const SYNCED_AT_KEY = 'recipes.syncedAt';
const ID_MAP_PREFIX = 'idmap.';

const connections = new Map<string, Promise<IDBPDatabase<RecipeBookDb>>>();

export const localDbName = (userId: string) => `recipe-book.${userId}`;

function database(userId: string): Promise<IDBPDatabase<RecipeBookDb>> {
  const name = localDbName(userId);
  let connection = connections.get(name);
  if (!connection) {
    connection = openDB<RecipeBookDb>(name, DB_VERSION, {
      upgrade(db) {
        db.createObjectStore('recipes', { keyPath: 'id' });
        db.createObjectStore('kv');
        db.createObjectStore('outbox', { keyPath: 'recipeId' });
      },
    });
    // A failed open (e.g. storage disabled) must not be cached forever.
    connection.catch(() => connections.delete(name));
    connections.set(name, connection);
  }
  return connection;
}

/** Closes every open connection; used by tests to start from a clean slate. */
export async function closeLocalDbs(): Promise<void> {
  const open = [...connections.values()];
  connections.clear();
  await Promise.all(open.map((connection) => connection.then((db) => db.close()).catch(() => {})));
}

type Listener = () => void;
const listeners = new Set<Listener>();

/** Notifies when the local database changed, e.g. after a background sync. */
export function subscribeLocalChanges(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function notifyLocalChanges(): void {
  listeners.forEach((listener) => listener());
}

export const newLocalRecipeId = () =>
  `local-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;

/** Recipes created on this device that the server has not assigned an id to yet. */
export const isLocalRecipeId = (id: string) => id.startsWith('local-');

/** The id to reference a recipe by on the server, or `undefined` while it only exists on this device. */
export const syncedRecipeId = (id: string | undefined) =>
  id && !isLocalRecipeId(id) ? id : undefined;

const newestFirst = (a: LocalRecipe, b: LocalRecipe) =>
  (b.updatedAt ?? '').localeCompare(a.updatedAt ?? '');

/** Reads never throw: a broken or disabled store just means "nothing saved on this device". */
async function safeRead<T>(read: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await read();
  } catch {
    return fallback;
  }
}

export function getLocalRecipes(userId: string): Promise<LocalRecipe[]> {
  return safeRead(async () => (await (await database(userId)).getAll('recipes')).sort(newestFirst), []);
}

export function getLocalRecipe(userId: string, id: string): Promise<LocalRecipe | null> {
  return safeRead(async () => (await (await database(userId)).get('recipes', id)) ?? null, null);
}

/** Whether the device holds a copy of the recipe list (synced at least once, or changed offline). */
export function hasLocalRecipes(userId: string): Promise<boolean> {
  return safeRead(async () => {
    const db = await database(userId);
    return (await db.get('kv', SYNCED_AT_KEY)) !== undefined || (await db.count('recipes')) > 0;
  }, false);
}

export function readLocal<T>(userId: string, key: string): Promise<T | null> {
  return safeRead(async () => ((await (await database(userId)).get('kv', key)) as T | undefined) ?? null, null);
}

export async function writeLocal(userId: string, key: string, value: unknown): Promise<void> {
  try {
    await (await database(userId)).put('kv', value, key);
  } catch {
    // Storage full or disabled: the app still works online.
  }
}

export function getOutbox(userId: string): Promise<OutboxOp[]> {
  return safeRead(
    async () =>
      (await (await database(userId)).getAll('outbox')).sort((a, b) =>
        a.editedAt.localeCompare(b.editedAt)
      ),
    []
  );
}

export function countPending(userId: string): Promise<number> {
  return safeRead(async () => (await database(userId)).count('outbox'), 0);
}

export function hasPendingChange(userId: string, recipeId: string): Promise<boolean> {
  return safeRead(async () => (await (await database(userId)).get('outbox', recipeId)) !== undefined, false);
}

/** Server id a recipe created offline received once it was synced. */
export function resolveSyncedId(userId: string, localId: string): Promise<string | null> {
  return readLocal<string>(userId, `${ID_MAP_PREFIX}${localId}`);
}

function toLocalRecipe(
  id: string,
  values: RecipeValues,
  createdAt: string,
  updatedAt: string
): LocalRecipe {
  return {
    id,
    title: values.title,
    description: values.description,
    ingredients: values.ingredients.map((ingredient, index) => ({
      id: `${id}-ingredient-${index}`,
      ...ingredient,
    })),
    instructions: values.instructions,
    prepTime: values.prepTime,
    cookTime: values.cookTime,
    servings: values.servings,
    calories: values.calories,
    timers: values.timers,
    rating: values.rating,
    notes: values.notes,
    tags: values.tags,
    videoUrl: values.videoUrl,
    imageUrl: values.imageUrl,
    sourceUrl: values.sourceUrl,
    sourceName: values.sourceName,
    servedWith: values.servedWith,
    createdAt,
    updatedAt,
    pending: true,
  };
}

/**
 * Replaces the local recipe list with the server's, keeping every recipe that
 * still has a change waiting in the outbox (the device's version is newer) and
 * hiding the ones deleted on this device. Returns the merged list.
 */
export async function applyServerRecipes(
  userId: string,
  serverRecipes: LocalRecipe[]
): Promise<LocalRecipe[]> {
  const db = await database(userId);
  const tx = db.transaction(['recipes', 'outbox', 'kv'], 'readwrite');
  const recipes = tx.objectStore('recipes');
  const pendingKinds = new Map(
    (await tx.objectStore('outbox').getAll()).map((op) => [op.recipeId, op.kind])
  );
  const kept = (await recipes.getAll()).filter((recipe) => {
    const kind = pendingKinds.get(recipe.id);
    return kind !== undefined && kind !== 'delete';
  });

  await recipes.clear();
  for (const recipe of serverRecipes) {
    if (!pendingKinds.has(recipe.id)) await recipes.put({ ...recipe, pending: false });
  }
  for (const recipe of kept) await recipes.put(recipe);
  await tx.objectStore('kv').put(new Date().toISOString(), SYNCED_AT_KEY);
  await tx.done;

  notifyLocalChanges();
  return getLocalRecipes(userId);
}

/** Stores the server's copy of one recipe unless the device has a newer, unsynced change. */
export async function applyServerRecipe(userId: string, recipe: LocalRecipe): Promise<LocalRecipe> {
  const db = await database(userId);
  const tx = db.transaction(['recipes', 'outbox'], 'readwrite');
  const pending = await tx.objectStore('outbox').get(recipe.id);
  let result: LocalRecipe | null = { ...recipe, pending: false };
  if (pending) {
    result = (await tx.objectStore('recipes').get(recipe.id)) ?? null;
  } else {
    await tx.objectStore('recipes').put(result);
  }
  await tx.done;
  notifyLocalChanges();
  return result ?? recipe;
}

/** Drops the local copy of a recipe the server no longer has, unless it changed on this device. */
export async function forgetLocalRecipe(userId: string, id: string): Promise<void> {
  const db = await database(userId);
  const tx = db.transaction(['recipes', 'outbox'], 'readwrite');
  if (!(await tx.objectStore('outbox').get(id))) await tx.objectStore('recipes').delete(id);
  await tx.done;
  notifyLocalChanges();
}

/** Removes local copies of recipes the server confirmed as deleted. */
export async function removeLocalRecipes(userId: string, ids: string[]): Promise<void> {
  const db = await database(userId);
  const tx = db.transaction('recipes', 'readwrite');
  for (const id of ids) await tx.store.delete(id);
  await tx.done;
  notifyLocalChanges();
}

/**
 * Saves a recipe on the device and queues it for the server. Without an `id`
 * a new recipe with a temporary `local-…` id is created.
 */
export async function saveLocalRecipe(
  userId: string,
  values: RecipeValues,
  id?: string
): Promise<LocalRecipe> {
  const now = new Date().toISOString();
  const recipeId = id ?? newLocalRecipeId();
  const db = await database(userId);
  const tx = db.transaction(['recipes', 'outbox'], 'readwrite');
  const outbox = tx.objectStore('outbox');
  const existing = await tx.objectStore('recipes').get(recipeId);
  const queued = await outbox.get(recipeId);

  const recipe = toLocalRecipe(recipeId, values, existing?.createdAt ?? now, now);
  await tx.objectStore('recipes').put(recipe);
  await outbox.put({
    kind: !id || queued?.kind === 'create' ? 'create' : 'update',
    recipeId,
    values,
    editedAt: now,
  });
  await tx.done;

  notifyLocalChanges();
  return recipe;
}

/** Deletes recipes on the device and queues the deletions for the server. */
export async function deleteLocalRecipes(userId: string, ids: string[]): Promise<void> {
  const now = new Date().toISOString();
  const db = await database(userId);
  const tx = db.transaction(['recipes', 'outbox'], 'readwrite');
  const outbox = tx.objectStore('outbox');
  for (const id of ids) {
    const queued = await outbox.get(id);
    await tx.objectStore('recipes').delete(id);
    // Never reached the server, so there is nothing to delete there.
    if (queued?.kind === 'create' || isLocalRecipeId(id)) await outbox.delete(id);
    else await outbox.put({ kind: 'delete', recipeId: id, editedAt: now });
  }
  await tx.done;
  notifyLocalChanges();
}

/**
 * Removes a delivered change from the outbox. When the user changed the recipe
 * again while it was being sent, the newer change stays queued.
 */
export async function completeOp(userId: string, op: OutboxOp): Promise<void> {
  const db = await database(userId);
  const tx = db.transaction('outbox', 'readwrite');
  const current = await tx.store.get(op.recipeId);
  if (current && current.editedAt === op.editedAt) await tx.store.delete(op.recipeId);
  await tx.done;
}

/**
 * Swaps a recipe created offline for the server's copy once the `create` went
 * through, and remembers the new id so open pages can follow it. Anything the
 * user did to the recipe meanwhile is carried over to the server id.
 */
export async function completeCreate(
  userId: string,
  op: Extract<OutboxOp, { kind: 'create' }>,
  serverRecipe: LocalRecipe
): Promise<void> {
  const db = await database(userId);
  const tx = db.transaction(['recipes', 'outbox', 'kv'], 'readwrite');
  const outbox = tx.objectStore('outbox');
  const recipes = tx.objectStore('recipes');
  const current = await outbox.get(op.recipeId);
  const localCopy = await recipes.get(op.recipeId);

  await outbox.delete(op.recipeId);
  await recipes.delete(op.recipeId);

  if (!current) {
    // Deleted on the device while it was being created on the server.
    await outbox.put({ kind: 'delete', recipeId: serverRecipe.id, editedAt: new Date().toISOString() });
  } else if (current.editedAt !== op.editedAt && current.kind === 'create') {
    // Edited again while being created: keep the newer version queued as an update.
    await outbox.put({ ...current, kind: 'update', recipeId: serverRecipe.id });
    await recipes.put({ ...(localCopy ?? serverRecipe), id: serverRecipe.id, pending: true });
  } else {
    await recipes.put({ ...serverRecipe, pending: false });
  }
  await tx.objectStore('kv').put(serverRecipe.id, `${ID_MAP_PREFIX}${op.recipeId}`);
  await tx.done;
  notifyLocalChanges();
}
