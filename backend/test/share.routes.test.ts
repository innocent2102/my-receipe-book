import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Api, asUser, createRecipe, db, insertRecipeRow, setupApi, USER_A, USER_B } from './helpers.js';

let api: Api;
let recipe: any;

beforeAll(async () => {
  api = await setupApi();
});

beforeEach(async () => {
  db().exec('DELETE FROM recipe_shares; DELETE FROM recipes;');
  recipe = await createRecipe(api, USER_A, { tags: ['Shared'] });
});

const share = (recipeId: unknown, user = USER_A) =>
  api.post('/api/share').set(asUser(user)).send({ recipeId });

const shareStatus = (recipeId: string, user = USER_A) =>
  api.get(`/api/share/recipe/${recipeId}`).set(asUser(user));

describe('POST /api/share', () => {
  it('creates an unguessable token, and re-sharing keeps it', async () => {
    const first = await share(recipe.id);
    expect(first.status).toBe(201);
    expect(first.body.data.token).toMatch(/^[A-Za-z0-9_-]{22}$/);

    const again = await share(recipe.id);
    expect(again.status).toBe(200);
    expect(again.body.data.token).toBe(first.body.data.token);
  });

  it("refuses unknown and other users' recipes but allows legacy ones", async () => {
    expect((await share(recipe.id, USER_B)).status).toBe(404);
    expect((await share('missing')).status).toBe(404);
    insertRecipeRow({ id: 'legacy', userId: null });
    expect((await share('legacy', USER_B)).status).toBe(201);
  });

  it('requires a recipe id', async () => {
    const res = await share(undefined);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Missing recipe id');
  });
});

describe('GET /api/share/recipe/:recipeId', () => {
  it('reports the current token or null', async () => {
    expect((await shareStatus(recipe.id)).body.data).toEqual({ token: null });
    const { token } = (await share(recipe.id)).body.data;
    expect((await shareStatus(recipe.id)).body.data).toEqual({ token });
  });

  it("hides another user's recipe", async () => {
    await share(recipe.id);
    expect((await shareStatus(recipe.id, USER_B)).status).toBe(404);
    expect((await shareStatus('%20')).status).toBe(400);
  });
});

describe('GET /api/share/view/:token', () => {
  it('shows the shared recipe to anyone, without a user', async () => {
    const { token } = (await share(recipe.id)).body.data;
    const res = await api.get(`/api/share/view/${token}`);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ token, recipe });
  });

  it('returns 404 for an unknown token and 400 for a blank one', async () => {
    const res = await api.get('/api/share/view/not-a-token');
    expect(res.status).toBe(404);
    expect(res.body.error).toBe('Share link not found');
    expect((await api.get('/api/share/view/%20')).status).toBe(400);
  });
});

describe('DELETE /api/share/recipe/:recipeId', () => {
  it('revokes the link immediately', async () => {
    const { token } = (await share(recipe.id)).body.data;

    expect((await api.delete(`/api/share/recipe/${recipe.id}`).set(asUser(USER_B))).status).toBe(404);

    const res = await api.delete(`/api/share/recipe/${recipe.id}`).set(asUser(USER_A));
    expect(res.body).toEqual({ success: true, data: { token: null } });
    expect((await api.get(`/api/share/view/${token}`)).status).toBe(404);

    const again = await api.delete(`/api/share/recipe/${recipe.id}`).set(asUser(USER_A));
    expect(again.status).toBe(404);
    expect(again.body.error).toBe('Recipe is not shared');
    expect((await api.delete('/api/share/recipe/%20').set(asUser(USER_A))).status).toBe(400);
  });

  it('happens automatically when the recipe is deleted', async () => {
    const { token } = (await share(recipe.id)).body.data;
    await api.delete(`/api/recipes/${recipe.id}`).set(asUser(USER_A));
    expect((await api.get(`/api/share/view/${token}`)).status).toBe(404);
  });
});

describe('POST /api/share/view/:token/import', () => {
  it("copies the shared recipe into the caller's book", async () => {
    const { token } = (await share(recipe.id)).body.data;
    const res = await api.post(`/api/share/view/${token}/import`).set(asUser(USER_B));

    expect(res.status).toBe(201);
    const copy = res.body.data;
    expect(copy.id).not.toBe(recipe.id);
    expect(copy).toMatchObject({
      title: recipe.title,
      instructions: recipe.instructions,
      tags: ['Shared'],
      ingredients: recipe.ingredients.map(({ name, amount, unit }: any) => ({ name, amount, unit })),
    });
    expect(db().prepare('SELECT user_id FROM recipes WHERE id = ?').get(copy.id)).toEqual({ user_id: USER_B });
    expect((await api.get('/api/tags').set(asUser(USER_B))).body.data).toEqual(['Shared']);
  });

  it('refuses to copy your own recipe', async () => {
    const { token } = (await share(recipe.id)).body.data;
    const res = await api.post(`/api/share/view/${token}/import`).set(asUser(USER_A));
    expect(res.status).toBe(409);
  });

  it('requires a user and a valid token', async () => {
    const { token } = (await share(recipe.id)).body.data;
    expect((await api.post(`/api/share/view/${token}/import`)).status).toBe(401);
    expect((await api.post('/api/share/view/unknown/import').set(asUser(USER_B))).status).toBe(404);
    expect((await api.post('/api/share/view/%20/import').set(asUser(USER_B))).status).toBe(400);
  });
});
