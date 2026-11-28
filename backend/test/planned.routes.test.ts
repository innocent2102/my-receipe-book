import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Api, asUser, createRecipe, db, insertRecipeRow, setupApi, USER_A, USER_B } from './helpers.js';

let api: Api;

beforeAll(async () => {
  api = await setupApi();
});

beforeEach(() => {
  db().exec('DELETE FROM planned_recipes; DELETE FROM recipes;');
});

const plan = (recipeId: unknown, user = USER_A) =>
  api.post('/api/planned').set(asUser(user)).send({ recipeId });

describe('/api/planned', () => {
  it('plans a recipe and returns planned recipes as summaries', async () => {
    const recipe = await createRecipe(api, USER_A);
    const res = await plan(recipe.id);

    expect(res.status).toBe(201);
    expect(res.body.data).toEqual([recipe]);
    expect((await api.get('/api/planned').set(asUser(USER_A))).body.data).toEqual([recipe]);
    expect((await api.get('/api/planned').set(asUser(USER_B))).body.data).toEqual([]);
  });

  it('treats planning twice as a no-op', async () => {
    const recipe = await createRecipe(api, USER_A);
    await plan(recipe.id);
    expect((await plan(recipe.id)).body.data).toHaveLength(1);
  });

  it('lists the most recently planned first', async () => {
    const first = await createRecipe(api, USER_A, { title: 'First' });
    const second = await createRecipe(api, USER_A, { title: 'Second' });
    await plan(first.id);
    await new Promise((resolve) => setTimeout(resolve, 5));
    const res = await plan(second.id);
    expect(res.body.data.map((r: any) => r.title)).toEqual(['Second', 'First']);
  });

  it('allows planning legacy recipes', async () => {
    insertRecipeRow({ id: 'legacy', userId: null });
    expect((await plan('legacy', USER_B)).body.data.map((r: any) => r.id)).toEqual(['legacy']);
  });

  it("refuses unknown and other users' recipes", async () => {
    const recipe = await createRecipe(api, USER_A);
    expect((await plan(recipe.id, USER_B)).status).toBe(404);
    expect((await plan('missing')).status).toBe(404);
  });

  it.each([undefined, '  ', 5])('requires a recipe id (%j)', async (recipeId) => {
    const res = await plan(recipeId);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Missing recipe id');
  });

  it('unplans by recipe id', async () => {
    const recipe = await createRecipe(api, USER_A);
    await plan(recipe.id);

    expect((await api.delete(`/api/planned/${recipe.id}`).set(asUser(USER_B))).status).toBe(404);

    const res = await api.delete(`/api/planned/${recipe.id}`).set(asUser(USER_A));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);

    const again = await api.delete(`/api/planned/${recipe.id}`).set(asUser(USER_A));
    expect(again.status).toBe(404);
    expect(again.body.error).toBe('Recipe is not planned');
    expect((await api.delete('/api/planned/%20').set(asUser(USER_A))).status).toBe(400);
  });

  it('drops the plan when the recipe is deleted', async () => {
    const recipe = await createRecipe(api, USER_A);
    await plan(recipe.id);
    await api.delete(`/api/recipes/${recipe.id}`).set(asUser(USER_A));
    expect((await api.get('/api/planned').set(asUser(USER_A))).body.data).toEqual([]);
  });
});
