import request from 'supertest';
import type { Database } from 'better-sqlite3';
import { createApp } from '../src/app.js';
import { getDatabase, initDatabase } from '../src/database.js';

export const USER_A = 'user-a';
export const USER_B = 'user-b';

export function asUser(id: string): Record<string, string> {
  return { 'x-user-id': id };
}

/** Initialises the per-file temp database and returns a supertest client for the app. */
export async function setupApi() {
  await initDatabase();
  return request(createApp());
}

export type Api = Awaited<ReturnType<typeof setupApi>>;

export function db(): Database {
  return getDatabase() as Database;
}

export function recipeInput(overrides: Record<string, unknown> = {}) {
  return {
    title: 'Pancakes',
    description: 'Fluffy pancakes',
    ingredients: [
      { name: 'Flour', amount: 200, unit: 'g' },
      { name: 'Milk', amount: 300, unit: 'ml' },
    ],
    instructions: ['Mix everything', 'Fry on a hot pan'],
    prepTime: 10,
    cookTime: 15,
    servings: 4,
    tags: ['breakfast'],
    ...overrides,
  };
}

/** Creates a recipe through the API and returns the saved detail. */
export async function createRecipe(
  api: Api,
  userId: string,
  overrides: Record<string, unknown> = {}
): Promise<any> {
  const res = await api.post('/api/recipes').set(asUser(userId)).send(recipeInput(overrides));
  if (res.status !== 201) throw new Error(`createRecipe failed: ${res.status}`);
  return res.body.data;
}

/** Inserts a recipe row directly, e.g. a legacy row without an owner. */
export function insertRecipeRow(
  values: { id: string; title?: string; userId?: string | null; imageUrl?: string | null; tags?: string | null }
): void {
  const now = new Date().toISOString();
  db()
    .prepare(
      `INSERT INTO recipes (id, title, user_id, image_url, tags, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      values.id,
      values.title ?? 'Legacy recipe',
      values.userId ?? null,
      values.imageUrl ?? null,
      values.tags ?? null,
      now,
      now
    );
}
