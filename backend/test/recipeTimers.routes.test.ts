import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Api, asUser, createRecipe, db, setupApi, USER_A, USER_B } from './helpers.js';

let api: Api;

beforeAll(async () => {
  api = await setupApi();
});

beforeEach(() => {
  db().exec('DELETE FROM recipe_shares; DELETE FROM recipes;');
});

const getRecipe = (id: string) => api.get(`/api/recipes/${id}`).set(asUser(USER_A));

describe('step timers', () => {
  it('stores timers per step and moves them along when empty steps are dropped', async () => {
    const recipe = await createRecipe(api, USER_A, {
      instructions: ['Mix', '   ', 'Bake for 20-25 minutes', 'Cool'],
      timers: [
        { step: 2, seconds: 1200, maxSeconds: 1500, text: '20-25 minutes', label: 'Bake' },
        { step: 3, seconds: 600 },
        { step: 1, seconds: 60 },
      ],
    });

    expect(recipe.instructions).toEqual(['Mix', 'Bake for 20-25 minutes', 'Cool']);
    expect(recipe.timers).toEqual([
      { step: 1, seconds: 1200, maxSeconds: 1500, text: '20-25 minutes', label: 'Bake' },
      { step: 2, seconds: 600 },
    ]);
    expect((await getRecipe(recipe.id)).body.data.timers).toEqual(recipe.timers);
    const list = await api.get('/api/recipes').set(asUser(USER_A));
    expect(list.body.data[0].timers).toEqual(recipe.timers);
  });

  it('drops invalid timers and caps the number per step', async () => {
    const recipe = await createRecipe(api, USER_A, {
      instructions: ['Boil'],
      timers: [
        { step: 0, seconds: 0 },
        { step: 0, seconds: -5 },
        { step: 0, seconds: 49 * 3600 },
        { step: 0, seconds: 'soon' },
        { step: 7, seconds: 60 },
        { step: 0, seconds: 90, maxSeconds: 30, label: `  ${'x'.repeat(150)}  ` },
        ...Array.from({ length: 12 }, () => ({ step: 0, seconds: 60 })),
      ],
    });

    expect(recipe.timers).toHaveLength(10);
    expect(recipe.timers[0]).toEqual({ step: 0, seconds: 90, label: 'x'.repeat(100) });
  });

  it('tells "never set" apart from "explicitly none"', async () => {
    const legacy = await createRecipe(api, USER_A);
    expect(legacy).not.toHaveProperty('timers');

    const none = await createRecipe(api, USER_A, { timers: [] });
    expect(none.timers).toEqual([]);
  });

  it('replaces the timers on update', async () => {
    const recipe = await createRecipe(api, USER_A, { timers: [{ step: 0, seconds: 60 }] });
    const res = await api
      .put(`/api/recipes/${recipe.id}`)
      .set(asUser(USER_A))
      .send({ title: 'Pancakes', ingredients: [], instructions: ['Mix', 'Fry'], timers: [{ step: 1, seconds: 120 }] });
    expect(res.status).toBe(200);
    expect(res.body.data.timers).toEqual([{ step: 1, seconds: 120 }]);
  });
});

describe('rating and notes', () => {
  it('stores a 1-5 rating and trimmed notes, and clears them', async () => {
    const recipe = await createRecipe(api, USER_A, { rating: 4.4, notes: '  Less salt\r\nMore pepper  ' });
    expect(recipe).toMatchObject({ rating: 4, notes: 'Less salt\nMore pepper' });

    for (const rating of [0, 6, 'great']) {
      expect(await createRecipe(api, USER_A, { rating })).not.toHaveProperty('rating');
    }

    const res = await api
      .put(`/api/recipes/${recipe.id}`)
      .set(asUser(USER_A))
      .send({ title: 'Pancakes', ingredients: [], instructions: [], rating: null, notes: '   ' });
    expect(res.body.data).not.toHaveProperty('rating');
    expect(res.body.data).not.toHaveProperty('notes');
  });

  it('keeps them private when the recipe is shared or copied', async () => {
    const recipe = await createRecipe(api, USER_A, {
      rating: 5,
      notes: 'My secret tweak',
      timers: [{ step: 0, seconds: 60 }],
    });
    const { token } = (await api.post('/api/share').set(asUser(USER_A)).send({ recipeId: recipe.id })).body.data;

    const view = (await api.get(`/api/share/view/${token}`)).body.data.recipe;
    expect(view).not.toHaveProperty('rating');
    expect(view).not.toHaveProperty('notes');
    expect(view.timers).toEqual([{ step: 0, seconds: 60 }]);

    const copy = await api.post(`/api/share/view/${token}/import`).set(asUser(USER_B));
    expect(copy.status).toBe(201);
    expect(copy.body.data).not.toHaveProperty('rating');
    expect(copy.body.data).not.toHaveProperty('notes');
    expect(copy.body.data.timers).toEqual([{ step: 0, seconds: 60 }]);
  });
});
