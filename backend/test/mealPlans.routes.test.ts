import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Api, asUser, createRecipe, db, insertRecipeRow, setupApi, USER_A, USER_B } from './helpers.js';

let api: Api;
let recipe: any;

beforeAll(async () => {
  api = await setupApi();
});

beforeEach(async () => {
  db().exec('DELETE FROM meal_plans; DELETE FROM recipes;');
  recipe = await createRecipe(api, USER_A);
});

const addEntry = (body: Record<string, unknown>, user = USER_A) =>
  api.post('/api/meal-plans').set(asUser(user)).send(body);

const range = (from: string, to: string, user = USER_A) =>
  api.get('/api/meal-plans').query({ from, to }).set(asUser(user));

describe('POST /api/meal-plans', () => {
  it('puts a recipe on a day', async () => {
    const res = await addEntry({ recipeId: recipe.id, date: '2026-03-02', time: '18:30' });
    expect(res.status).toBe(201);
    expect(res.body.data).toEqual({ id: expect.any(String) });

    expect((await range('2026-03-02', '2026-03-02')).body.data).toEqual([
      { id: res.body.data.id, date: '2026-03-02', time: '18:30', servings: 1, recipe },
    ]);
  });

  it('stores how many servings the meal is', async () => {
    await addEntry({ recipeId: recipe.id, date: '2026-03-02', servings: 3 });
    expect((await range('2026-03-02', '2026-03-02')).body.data[0].servings).toBe(3);
  });

  it('treats entries saved before servings existed as one serving', async () => {
    const res = await addEntry({ recipeId: recipe.id, date: '2026-03-02', servings: 2 });
    db().prepare('UPDATE meal_plans SET servings = NULL WHERE id = ?').run(res.body.data.id);
    expect((await range('2026-03-02', '2026-03-02')).body.data[0].servings).toBe(1);
  });

  it.each([0, 51, 1.5, '2'])('rejects %j servings', async (servings) => {
    const res = await addEntry({ recipeId: recipe.id, date: '2026-03-02', servings });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Servings must be a whole number from 1 to 50');
  });

  it.each([
    [{ date: '2026-03-02' }, 'Missing recipe id', false],
    [{ date: '02.03.2026' }, 'Invalid date', true],
    [{ date: '2026-02-30' }, 'Invalid date', true],
    [{}, 'Invalid date', true],
    [{ date: '2026-03-02', time: '24:00' }, 'Invalid time', true],
    [{ date: '2026-03-02', time: '7:00' }, 'Invalid time', true],
  ])('rejects %j with "%s"', async (body, error, withRecipe) => {
    const res = await addEntry(withRecipe ? { recipeId: recipe.id, ...body } : body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(error);
  });

  it("refuses unknown and other users' recipes but allows legacy ones", async () => {
    expect((await addEntry({ recipeId: recipe.id, date: '2026-03-02' }, USER_B)).status).toBe(404);
    expect((await addEntry({ recipeId: 'missing', date: '2026-03-02' })).status).toBe(404);

    insertRecipeRow({ id: 'legacy', userId: null });
    expect((await addEntry({ recipeId: 'legacy', date: '2026-03-02' }, USER_B)).status).toBe(201);
    expect((await range('2026-03-02', '2026-03-02', USER_B)).body.data[0].recipe.id).toBe('legacy');
  });
});

describe('GET /api/meal-plans', () => {
  it('returns entries in the inclusive range ordered by date, then time with untimed last', async () => {
    const other = await createRecipe(api, USER_A, { title: 'Other' });
    await addEntry({ recipeId: recipe.id, date: '2026-03-01' });
    await addEntry({ recipeId: other.id, date: '2026-03-02' });
    await addEntry({ recipeId: recipe.id, date: '2026-03-02', time: '19:00' });
    await addEntry({ recipeId: other.id, date: '2026-03-02', time: '08:00' });
    await addEntry({ recipeId: recipe.id, date: '2026-03-08' });
    await addEntry({ recipeId: recipe.id, date: '2026-02-28' });

    const res = await range('2026-03-01', '2026-03-07');
    expect(res.status).toBe(200);
    expect(res.body.data.map((e: any) => [e.date, e.time ?? null, e.recipe.title])).toEqual([
      ['2026-03-01', null, 'Pancakes'],
      ['2026-03-02', '08:00', 'Other'],
      ['2026-03-02', '19:00', 'Pancakes'],
      ['2026-03-02', null, 'Other'],
    ]);
  });

  it("does not show other users' entries", async () => {
    await addEntry({ recipeId: recipe.id, date: '2026-03-01' });
    expect((await range('2026-01-01', '2026-12-31', USER_B)).body.data).toEqual([]);
  });

  it('omits entries whose recipe the user can no longer see', async () => {
    await addEntry({ recipeId: recipe.id, date: '2026-03-01' });
    db().prepare('UPDATE recipes SET user_id = ? WHERE id = ?').run(USER_B, recipe.id);
    expect((await range('2026-03-01', '2026-03-01')).body.data).toEqual([]);
  });

  it.each([
    ['', '2026-03-01'],
    ['2026-03-01', 'soon'],
    ['2026-03-05', '2026-03-01'],
    ['2026-13-01', '2026-13-02'],
  ])('rejects the range %s..%s', async (from, to) => {
    const res = await range(from, to);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Invalid date range');
  });
});

describe('PUT /api/meal-plans/:id', () => {
  let entryId: string;

  beforeEach(async () => {
    entryId = (await addEntry({ recipeId: recipe.id, date: '2026-03-01', time: '12:00' })).body.data.id;
  });

  const move = (body: Record<string, unknown>, user = USER_A) =>
    api.put(`/api/meal-plans/${entryId}`).set(asUser(user)).send(body);

  const entry = async () => (await range('2026-01-01', '2026-12-31')).body.data[0];

  it('moves an entry to another day, keeping its time', async () => {
    const res = await move({ date: '2026-03-04' });
    expect(res.body).toEqual({ success: true, data: { id: entryId } });
    expect(await entry()).toMatchObject({ date: '2026-03-04', time: '12:00' });
  });

  it('changes or clears the time, keeping the date', async () => {
    await move({ time: '09:15' });
    expect(await entry()).toMatchObject({ date: '2026-03-01', time: '09:15' });

    await move({ time: '' });
    expect(await entry()).not.toHaveProperty('time');
  });

  it.each([
    [{ date: '2026-02-29' }, 'Invalid date'],
    [{ time: '12:60' }, 'Invalid time'],
  ])('rejects %j', async (body, error) => {
    const res = await move(body);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(error);
  });

  it("returns 404 for another user's or an unknown entry", async () => {
    expect((await move({ date: '2026-03-04' }, USER_B)).status).toBe(404);
    expect((await api.put('/api/meal-plans/missing').set(asUser(USER_A)).send({})).status).toBe(404);
    expect((await api.put('/api/meal-plans/%20').set(asUser(USER_A)).send({})).status).toBe(400);
    expect(await entry()).toMatchObject({ date: '2026-03-01' });
  });
});

describe('DELETE /api/meal-plans/:id', () => {
  it('removes only an owned entry', async () => {
    const id = (await addEntry({ recipeId: recipe.id, date: '2026-03-01' })).body.data.id;

    expect((await api.delete(`/api/meal-plans/${id}`).set(asUser(USER_B))).status).toBe(404);
    const res = await api.delete(`/api/meal-plans/${id}`).set(asUser(USER_A));
    expect(res.body).toEqual({ success: true, data: { id } });
    expect((await api.delete(`/api/meal-plans/${id}`).set(asUser(USER_A))).status).toBe(404);
    expect((await api.delete('/api/meal-plans/%20').set(asUser(USER_A))).status).toBe(400);
  });

  it('happens automatically when the recipe is deleted', async () => {
    await addEntry({ recipeId: recipe.id, date: '2026-03-01' });
    await api.delete(`/api/recipes/${recipe.id}`).set(asUser(USER_A));
    expect(db().prepare('SELECT COUNT(*) AS n FROM meal_plans').get()).toEqual({ n: 0 });
  });
});
