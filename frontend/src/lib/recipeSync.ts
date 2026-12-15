'use client';

import {
  applyServerRecipe,
  applyServerRecipes,
  completeCreate,
  completeOp,
  deleteLocalRecipes,
  forgetLocalRecipe,
  getOutbox,
  hasPendingChange,
  isLocalRecipeId,
  notifyLocalChanges,
  removeLocalRecipes,
  resolveSyncedId,
  saveLocalRecipe,
  type LocalRecipe,
  type OutboxOp,
  type RecipeValues,
} from './localDb';
import { isOnlineNow } from './useOnline';

/** The server could not be reached; the change can be kept and retried later. */
export class OfflineError extends Error {}
export class UnauthorizedError extends Error {}
/** The server answered with an error status; `serverMessage` is its `error` text, if any. */
export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly serverMessage?: string
  ) {
    super(serverMessage || `Request failed (${status})`);
  }
}

type ApiResponse<T> = { success?: boolean; data?: T; error?: string };

async function request<T>(input: string, init?: RequestInit): Promise<ApiResponse<T>> {
  if (!isOnlineNow()) throw new OfflineError('Offline');
  let res: Response;
  try {
    res = await fetch(input, { cache: 'no-store', ...init });
  } catch (error) {
    throw new OfflineError(error instanceof Error ? error.message : 'Request failed');
  }
  if (res.status === 401) throw new UnauthorizedError('Unauthorized');
  const json = (await res.json().catch(() => ({}))) as ApiResponse<T>;
  if (!res.ok || json.success === false) throw new RequestError(res.status, json.error);
  return json;
}

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const recipeUrl = (id: string) => `/api/recipes?id=${encodeURIComponent(id)}`;


/** Transient failures keep the change queued; anything else means the server rejected it for good. */
const isTransient = (error: unknown) =>
  error instanceof OfflineError ||
  error instanceof UnauthorizedError ||
  (error instanceof RequestError && error.status >= 500);

async function fetchServerRecipe(id: string): Promise<LocalRecipe | null> {
  try {
    return (await request<LocalRecipe>(recipeUrl(id))).data ?? null;
  } catch (error) {
    if (error instanceof RequestError && error.status === 404) return null;
    throw error;
  }
}

/** Last write wins: a server copy edited after the queued change beats it. */
const serverIsNewer = (server: LocalRecipe, op: OutboxOp) =>
  Boolean(server.updatedAt && server.updatedAt > op.editedAt);

/**
 * Points "serve with" links at the server ids of recipes created offline. `unresolved`
 * tells whether a linked recipe still exists only on this device.
 */
async function withSyncedLinks(
  userId: string,
  values: RecipeValues
): Promise<{ values: RecipeValues; unresolved: boolean }> {
  if (!values.servedWith?.some((link) => 'recipeId' in link && isLocalRecipeId(link.recipeId))) {
    return { values, unresolved: false };
  }
  let unresolved = false;
  const servedWith = await Promise.all(
    values.servedWith.map(async (link) => {
      if (!('recipeId' in link) || !isLocalRecipeId(link.recipeId)) return link;
      const syncedId = await resolveSyncedId(userId, link.recipeId);
      if (!syncedId) unresolved = true;
      return syncedId ? { ...link, recipeId: syncedId } : link;
    })
  );
  return { values: { ...values, servedWith }, unresolved };
}

async function deliver(userId: string, op: OutboxOp): Promise<void> {
  if (op.kind === 'create') {
    const { values } = await withSyncedLinks(userId, op.values);
    const json = await request<LocalRecipe>('/api/recipes', jsonInit('POST', values));
    if (!json.data) throw new RequestError(500);
    await completeCreate(userId, op, json.data);
    return;
  }

  const server = await fetchServerRecipe(op.recipeId);
  if (!server) {
    // Already gone on the server: an edit cannot be applied, a delete is done.
    await completeOp(userId, op);
    await forgetLocalRecipe(userId, op.recipeId);
    return;
  }
  if (serverIsNewer(server, op)) {
    await completeOp(userId, op);
    await applyServerRecipe(userId, server);
    return;
  }

  if (op.kind === 'update') {
    const { values } = await withSyncedLinks(userId, op.values);
    const json = await request<LocalRecipe>(recipeUrl(op.recipeId), jsonInit('PUT', values));
    await completeOp(userId, op);
    if (json.data) await applyServerRecipe(userId, json.data);
  } else {
    try {
      await request(recipeUrl(op.recipeId), { method: 'DELETE' });
    } catch (error) {
      if (!(error instanceof RequestError && error.status === 404)) throw error;
    }
    await completeOp(userId, op);
  }
}

/** Local ids of queued creates this change links to as "serve with" (other than itself). */
const linkedQueuedCreates = (op: OutboxOp, queuedCreates: Set<string>) =>
  op.kind === 'delete'
    ? false
    : (op.values.servedWith ?? []).some(
        (link) => 'recipeId' in link && link.recipeId !== op.recipeId && queuedCreates.has(link.recipeId)
      );

async function replay(userId: string): Promise<void> {
  let pending = await getOutbox(userId);
  const queuedCreates = new Set(pending.filter((op) => op.kind === 'create').map((op) => op.recipeId));
  while (pending.length > 0) {
    // Changes linking to a recipe whose create is still queued wait until it has a server id.
    // When nothing can go ahead (recipes linking to each other), send in order anyway.
    const ready = pending.filter((op) => !linkedQueuedCreates(op, queuedCreates));
    const batch = ready.length > 0 ? ready : pending.slice(0, 1);
    for (const op of batch) {
      try {
        await deliver(userId, op);
      } catch (error) {
        // Still unreachable: keep this and everything after it for the next attempt.
        if (isTransient(error)) return;
        // Rejected for good (e.g. invalid data): drop it so it cannot block the queue.
        await completeOp(userId, op);
        if (op.kind === 'create') await removeLocalRecipes(userId, [op.recipeId]);
      }
      queuedCreates.delete(op.recipeId);
    }
    pending = pending.filter((op) => !batch.includes(op));
  }
}

const flushing = new Map<string, Promise<void>>();

/**
 * Sends every queued change to the server. Safe to call at any time: runs once
 * per user at a time and never throws, failed deliveries simply stay queued.
 */
export function flushOutbox(userId: string): Promise<void> {
  const running = flushing.get(userId);
  if (running) return running;
  const run = replay(userId)
    .catch(() => {})
    .finally(() => {
      flushing.delete(userId);
      notifyLocalChanges();
    });
  flushing.set(userId, run);
  return run;
}

/** Delivers queued changes, then replaces the local list with the server's. */
export async function refreshRecipes(userId: string): Promise<LocalRecipe[]> {
  await flushOutbox(userId);
  const json = await request<LocalRecipe[]>('/api/recipes');
  if (!Array.isArray(json.data)) throw new RequestError(500);
  return applyServerRecipes(userId, json.data);
}

/**
 * Refreshes one recipe from the server. Returns `null` when the server no longer
 * has it; a version changed on this device and not synced yet wins over the server's.
 */
export async function refreshRecipe(userId: string, id: string): Promise<LocalRecipe | null> {
  const server = await fetchServerRecipe(id);
  if (!server) {
    if (await hasPendingChange(userId, id)) return null;
    await forgetLocalRecipe(userId, id);
    return null;
  }
  return applyServerRecipe(userId, server);
}

export type SaveResult = { recipe: LocalRecipe; queued: boolean };

/**
 * Creates (no `id`) or updates a recipe. Goes straight to the server when
 * possible; with no connection — or while an older change to the same recipe is
 * still queued, so changes keep their order — it is saved on the device and
 * synced later. Server-side rejections are thrown to the caller.
 */
export async function saveRecipe(
  userId: string,
  values: RecipeValues,
  id?: string
): Promise<SaveResult> {
  const synced = await withSyncedLinks(userId, values);
  // A link to a recipe not on the server yet must wait in the queue behind that recipe.
  const direct =
    isOnlineNow() &&
    !synced.unresolved &&
    (!id || (!isLocalRecipeId(id) && !(await hasPendingChange(userId, id))));

  if (direct) {
    try {
      const json = id
        ? await request<LocalRecipe>(recipeUrl(id), jsonInit('PUT', synced.values))
        : await request<LocalRecipe>('/api/recipes', jsonInit('POST', synced.values));
      const recipe = json.data ? await applyServerRecipe(userId, json.data) : { id: id ?? '', ...values };
      return { recipe: recipe as LocalRecipe, queued: false };
    } catch (error) {
      if (!(error instanceof OfflineError)) throw error;
    }
  }

  const recipe = await saveLocalRecipe(userId, values, id);
  if (isOnlineNow()) void flushOutbox(userId);
  return { recipe, queued: true };
}

/** The writable fields of a stored recipe, i.e. what saving it unchanged would send. */
export function recipeValuesOf(recipe: LocalRecipe): RecipeValues {
  return {
    title: recipe.title,
    description: recipe.description,
    ingredients: (recipe.ingredients ?? []).map(({ name, amount, unit }) => ({ name, amount, unit })),
    instructions: recipe.instructions ?? [],
    prepTime: recipe.prepTime,
    cookTime: recipe.cookTime,
    servings: recipe.servings,
    calories: recipe.calories,
    timers: recipe.timers,
    rating: recipe.rating,
    notes: recipe.notes,
    tags: recipe.tags,
    videoUrl: recipe.videoUrl,
    imageUrl: recipe.imageUrl,
    sourceUrl: recipe.sourceUrl,
    sourceName: recipe.sourceName,
    servedWith: recipe.servedWith,
  };
}

/** Gives an existing recipe a photo, keeping everything else as it is. */
export function setRecipeImage(userId: string, recipe: LocalRecipe, imageUrl: string): Promise<SaveResult> {
  return saveRecipe(userId, { ...recipeValuesOf(recipe), imageUrl }, recipe.id);
}

export type DeleteResult = { deleted: string[]; notFound: string[]; queued: boolean };

/**
 * Deletes recipes, directly on the server when possible and otherwise on the
 * device with the deletion queued. A single missing recipe is reported as a
 * 404 `RequestError`; bulk deletions (several ids or `bulk: true`) report
 * missing ids in `notFound`.
 */
export async function deleteRecipes(
  userId: string,
  ids: string[],
  { bulk = ids.length > 1 }: { bulk?: boolean } = {}
): Promise<DeleteResult> {
  const queueLocally = async (): Promise<DeleteResult> => {
    await deleteLocalRecipes(userId, ids);
    if (isOnlineNow()) void flushOutbox(userId);
    return { deleted: ids, notFound: [], queued: true };
  };

  const pending = await Promise.all(
    ids.map(async (id) => isLocalRecipeId(id) || (await hasPendingChange(userId, id)))
  );
  if (!isOnlineNow() || pending.some(Boolean)) return queueLocally();

  try {
    if (!bulk) {
      await request(recipeUrl(ids[0]), { method: 'DELETE' });
      await removeLocalRecipes(userId, ids);
      return { deleted: ids, notFound: [], queued: false };
    }
    const json = await request<{ deleted?: string[]; notFound?: string[] }>(
      '/api/recipes/bulk-delete',
      jsonInit('POST', { ids })
    );
    const deleted = json.data?.deleted ?? [];
    const notFound = json.data?.notFound ?? [];
    // Missing on the server means gone for this user too.
    await removeLocalRecipes(userId, [...deleted, ...notFound]);
    return { deleted, notFound, queued: false };
  } catch (error) {
    if (error instanceof OfflineError) return queueLocally();
    throw error;
  }
}
