import { afterEach, beforeAll, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

vi.mock('dns/promises', () => {
  const lookup = vi.fn(async () => [{ address: '93.184.216.34', family: 4 }]);
  return { lookup, default: { lookup } };
});

const aiProvider = vi.hoisted(() => ({
  options: [] as unknown[],
  extractRecipe: vi.fn(),
  findDishPages: vi.fn(),
  estimateCalories: vi.fn(),
}));
vi.mock('../src/recipeAi/index.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/recipeAi/index.js')>()),
  createOpenAiProvider: (options: unknown) => {
    aiProvider.options.push(options);
    return {
      name: 'fake-ai',
      extractRecipe: aiProvider.extractRecipe,
      findDishPages: aiProvider.findDishPages,
      estimateCalories: aiProvider.estimateCalories,
    };
  },
}));

import { logger } from '../src/logging/index.js';
import { setAiEntitlementPolicy } from '../src/aiFeatures.js';
import { AiProviderError } from '../src/recipeAi/errors.js';
import {
  createRecipeForUser,
  findOwnedRecipeId,
  loadRecipeDetail,
  toRecipeSummaries,
} from '../src/routes/recipes.js';
import {
  type Api,
  asUser,
  createRecipe,
  db,
  insertRecipeRow,
  recipeInput,
  setupApi,
  USER_A,
  USER_B,
} from './helpers.js';

let api: Api;

beforeAll(async () => {
  api = await setupApi();
});

beforeEach(() => {
  db().exec('DELETE FROM recipes; DELETE FROM recipe_images; DELETE FROM ingredient_catalog; DELETE FROM tag_catalog; DELETE FROM unit_catalog;');
});

function insertImage(id: string) {
  db()
    .prepare(`INSERT INTO recipe_images (id, user_id, mime_type, data, created_at) VALUES (?, ?, ?, ?, ?)`)
    .run(id, USER_A, 'image/png', Buffer.from([1, 2, 3]), new Date().toISOString());
}

const imageExists = (id: string) =>
  db().prepare('SELECT 1 FROM recipe_images WHERE id = ?').get(id) !== undefined;

describe('POST /api/recipes', () => {
  it('creates a recipe with its ingredients, steps and tags', async () => {
    const res = await api.post('/api/recipes').set(asUser(USER_A)).send(recipeInput());

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    expect(res.body.data).toMatchObject({
      id: expect.any(String),
      title: 'Pancakes',
      description: 'Fluffy pancakes',
      ingredients: [
        { id: expect.any(String), name: 'Flour', amount: 200, unit: 'g' },
        { id: expect.any(String), name: 'Milk', amount: 300, unit: 'ml' },
      ],
      instructions: ['Mix everything', 'Fry on a hot pan'],
      prepTime: 10,
      cookTime: 15,
      servings: 4,
      tags: ['breakfast'],
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
    });
    expect(db().prepare('SELECT user_id FROM recipes WHERE id = ?').get(res.body.data.id)).toEqual({
      user_id: USER_A,
    });
  });

  it('normalizes untrusted input', async () => {
    const res = await api
      .post('/api/recipes')
      .set(asUser(USER_A))
      .send({
        title: '  Soup  ',
        description: '   ',
        ingredients: [
          { name: ' Water ', amount: '1.5', unit: ' l ' },
          { name: 'Salt', amount: 'a pinch' },
          { name: '   ', amount: 1 },
          'not an object',
          null,
        ],
        instructions: ['  Boil  ', '', 7, '   '],
        prepTime: '20',
        cookTime: 'soon',
        servings: Number.NaN,
        tags: [' Hot ', '', 3, 'Winter'],
        videoUrl: 'https://vimeo.com/123',
        sourceUrl: 'https://example.com',
        imageUrl: 'data:image/png;base64,AAAA',
      });

    expect(res.status).toBe(201);
    const recipe = res.body.data;
    expect(recipe).toMatchObject({
      title: 'Soup',
      ingredients: [
        { name: 'Water', amount: 1.5, unit: 'l' },
        { name: 'Salt', amount: 0, unit: '' },
      ],
      instructions: ['Boil'],
      prepTime: 20,
      tags: ['Hot', 'Winter'],
      sourceUrl: 'https://example.com/',
    });
    for (const key of ['description', 'cookTime', 'servings', 'videoUrl', 'imageUrl']) {
      expect(recipe).not.toHaveProperty(key);
    }
  });

  it('stores no tags when none are valid', async () => {
    const recipe = await createRecipe(api, USER_A, { tags: 'not-an-array' });
    expect(recipe).not.toHaveProperty('tags');
  });

  describe('video URLs', () => {
    it.each([
      ['https://www.youtube.com/watch?v=abc', true],
      ['https://m.youtube.com/watch?v=abc', true],
      ['https://music.youtube.com/watch?v=abc', true],
      ['https://www.youtube-nocookie.com/embed/abc', true],
      ['http://youtu.be/abc', true],
      ['ftp://youtube.com/abc', false],
      ['https://evil-youtube.com/abc', false],
      ['not a url', false],
    ])('%s kept: %s', async (videoUrl, kept) => {
      const recipe = await createRecipe(api, USER_A, { videoUrl });
      expect(recipe.videoUrl).toBe(kept ? videoUrl : undefined);
    });
  });

  describe('source and image URLs', () => {
    it.each([
      ['sourceUrl', 'javascript:alert(1)', undefined],
      ['sourceUrl', 'nonsense', undefined],
      ['imageUrl', '/api/images/abc_DEF-1.jpg', '/api/images/abc_DEF-1.jpg'],
      ['imageUrl', 'https://cdn.example.com/a.jpg', 'https://cdn.example.com/a.jpg'],
      ['imageUrl', '/relative/a.jpg', undefined],
      ['imageUrl', 'ftp://cdn.example.com/a.jpg', undefined],
    ])('%s %s -> %s', async (field, value, expected) => {
      const recipe = await createRecipe(api, USER_A, { [field]: value });
      expect(recipe[field]).toBe(expected);
    });
  });

  it.each([{}, { title: '   ' }, { title: 42 }])('rejects a payload without a title (%j)', async (body) => {
    const res = await api.post('/api/recipes').set(asUser(USER_A)).send(body);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, error: 'Title is required' });
  });

  it('adds ingredient names, units and tags to the autocomplete catalogs', async () => {
    await createRecipe(api, USER_A, { tags: ['Dinner'] });
    expect((await api.get('/api/ingredients').set(asUser(USER_A))).body.data).toEqual(['Flour', 'Milk']);
    expect((await api.get('/api/tags').set(asUser(USER_A))).body.data).toEqual(['Dinner']);
    expect((await api.get('/api/units').set(asUser(USER_A))).body.data).toEqual(['g', 'ml']);
    expect((await api.get('/api/tags').set(asUser(USER_B))).body.data).toEqual([]);
  });
});

describe('GET /api/recipes', () => {
  it("lists the user's recipes and legacy recipes, newest first", async () => {
    const first = await createRecipe(api, USER_A, { title: 'First' });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await createRecipe(api, USER_A, { title: 'Second' });
    await createRecipe(api, USER_B, { title: 'Not mine' });
    insertRecipeRow({ id: 'legacy-null', title: 'Legacy null', userId: null });
    insertRecipeRow({ id: 'legacy-empty', title: 'Legacy empty', userId: '' });

    const res = await api.get('/api/recipes').set(asUser(USER_A));

    expect(res.status).toBe(200);
    const titles = res.body.data.map((r: any) => r.title);
    expect(titles).toHaveLength(4);
    expect(titles).toEqual(expect.arrayContaining(['First', 'Second', 'Legacy null', 'Legacy empty']));
    expect(titles.indexOf('Second')).toBeLessThan(titles.indexOf('First'));

    const summary = res.body.data.find((r: any) => r.id === second.id);
    expect(summary).toEqual(second);
    expect(res.body.data.find((r: any) => r.id === first.id).ingredients).toHaveLength(2);
  });

  it('returns an empty list for a new user', async () => {
    const res = await api.get('/api/recipes').set(asUser('nobody'));
    expect(res.body).toEqual({ success: true, data: [] });
  });
});

describe('GET /api/recipes/:id', () => {
  it('returns the recipe for its owner', async () => {
    const created = await createRecipe(api, USER_A);
    const res = await api.get(`/api/recipes/${created.id}`).set(asUser(USER_A));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(created);
  });

  it("hides another user's recipe", async () => {
    const created = await createRecipe(api, USER_A);
    const res = await api.get(`/api/recipes/${created.id}`).set(asUser(USER_B));
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ success: false, error: 'Recipe not found' });
  });

  it('shows legacy recipes to every user', async () => {
    insertRecipeRow({ id: 'legacy', title: 'Legacy', userId: null });
    const res = await api.get('/api/recipes/legacy').set(asUser(USER_B));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ id: 'legacy', title: 'Legacy', ingredients: [], instructions: [] });
  });

  it('returns 404 for an unknown id and 400 for a blank one', async () => {
    expect((await api.get('/api/recipes/missing').set(asUser(USER_A))).status).toBe(404);
    expect((await api.get('/api/recipes/%20').set(asUser(USER_A))).status).toBe(400);
  });
});

describe('PUT /api/recipes/:id', () => {
  it('persists the submitted ingredient order in detail and list responses', async () => {
    const created = await api.post('/api/recipes').set(asUser(USER_A)).send(recipeInput());
    expect(created.status).toBe(201);
    const { id } = created.body.data;
    const ingredients = [
      { name: 'Milk', amount: 300, unit: 'ml' },
      { name: 'Flour', amount: 200, unit: 'g' },
    ];

    const updated = await api.put(`/api/recipes/${id}`).set(asUser(USER_A)).send(recipeInput({ ingredients }));
    expect(updated.status).toBe(200);
    const detail = await api.get(`/api/recipes/${id}`).set(asUser(USER_A));
    expect(detail.body.data.ingredients).toMatchObject(ingredients);
    const list = await api.get('/api/recipes').set(asUser(USER_A));
    expect(list.body.data.find((recipe: { id: string }) => recipe.id === id).ingredients).toMatchObject(ingredients);
  });

  it('replaces fields, ingredients and steps', async () => {
    const created = await createRecipe(api, USER_A);
    const res = await api
      .put(`/api/recipes/${created.id}`)
      .set(asUser(USER_A))
      .send({
        title: 'Crepes',
        ingredients: [{ name: 'Eggs', amount: 3, unit: '' }],
        instructions: ['Whisk', 'Fry thin'],
        tags: ['French'],
      });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      id: created.id,
      title: 'Crepes',
      ingredients: [{ name: 'Eggs', amount: 3, unit: '' }],
      instructions: ['Whisk', 'Fry thin'],
      tags: ['French'],
      createdAt: created.createdAt,
    });
    expect(res.body.data).not.toHaveProperty('description');
    expect(db().prepare('SELECT COUNT(*) AS n FROM ingredients').get()).toEqual({ n: 1 });
    expect((await api.get('/api/tags').set(asUser(USER_A))).body.data).toEqual(['breakfast', 'French']);
    // Blank units are not remembered; the ones from the first save stay.
    expect((await api.get('/api/units').set(asUser(USER_A))).body.data).toEqual(['g', 'ml']);
  });

  it('claims ownership of a legacy recipe', async () => {
    insertRecipeRow({ id: 'legacy', userId: null });
    const res = await api.put('/api/recipes/legacy').set(asUser(USER_B)).send({ title: 'Mine now' });
    expect(res.status).toBe(200);
    expect(db().prepare('SELECT user_id FROM recipes WHERE id = ?').get('legacy')).toEqual({ user_id: USER_B });
    expect((await api.get('/api/recipes/legacy').set(asUser(USER_A))).status).toBe(404);
  });

  it("refuses to edit another user's recipe", async () => {
    const created = await createRecipe(api, USER_A);
    const res = await api.put(`/api/recipes/${created.id}`).set(asUser(USER_B)).send({ title: 'Hacked' });
    expect(res.status).toBe(404);
    expect(loadRecipeDetail(db(), created.id)?.title).toBe('Pancakes');
  });

  it('validates the id and title', async () => {
    const created = await createRecipe(api, USER_A);
    expect((await api.put(`/api/recipes/${created.id}`).set(asUser(USER_A)).send({ title: '' })).status).toBe(400);
    expect((await api.put('/api/recipes/%20').set(asUser(USER_A)).send({ title: 'x' })).status).toBe(400);
    expect((await api.put('/api/recipes/missing').set(asUser(USER_A)).send({ title: 'x' })).status).toBe(404);
  });

  it('deletes the previous uploaded photo when it is replaced and unused', async () => {
    insertImage('old.png');
    const created = await createRecipe(api, USER_A, { imageUrl: '/api/images/old.png' });

    await api.put(`/api/recipes/${created.id}`).set(asUser(USER_A)).send(recipeInput({ imageUrl: '/api/images/old.png' }));
    expect(imageExists('old.png')).toBe(true);

    await api.put(`/api/recipes/${created.id}`).set(asUser(USER_A)).send(recipeInput({ imageUrl: 'https://cdn/x.jpg' }));
    expect(imageExists('old.png')).toBe(false);
  });

  it('keeps a replaced photo that another recipe still uses', async () => {
    insertImage('shared.png');
    const one = await createRecipe(api, USER_A, { imageUrl: '/api/images/shared.png' });
    await createRecipe(api, USER_A, { imageUrl: '/api/images/shared.png' });

    await api.put(`/api/recipes/${one.id}`).set(asUser(USER_A)).send(recipeInput());
    expect(imageExists('shared.png')).toBe(true);
  });
});

describe('DELETE /api/recipes/:id', () => {
  it('deletes an owned recipe with its rows and unused photo', async () => {
    insertImage('photo.png');
    const created = await createRecipe(api, USER_A, { imageUrl: '/api/images/photo.png' });

    const res = await api.delete(`/api/recipes/${created.id}`).set(asUser(USER_A));
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(imageExists('photo.png')).toBe(false);
    expect(db().prepare('SELECT COUNT(*) AS n FROM ingredients').get()).toEqual({ n: 0 });
    expect((await api.delete(`/api/recipes/${created.id}`).set(asUser(USER_A))).status).toBe(404);
  });

  it("refuses to delete another user's recipe", async () => {
    const created = await createRecipe(api, USER_A);
    expect((await api.delete(`/api/recipes/${created.id}`).set(asUser(USER_B))).status).toBe(404);
    expect(findOwnedRecipeId(db(), created.id, USER_A)).toBe(created.id);
  });

  it('lets any user delete a legacy recipe', async () => {
    insertRecipeRow({ id: 'legacy', userId: '' });
    expect((await api.delete('/api/recipes/legacy').set(asUser(USER_B))).status).toBe(200);
  });

  it('rejects a blank id', async () => {
    expect((await api.delete('/api/recipes/%20').set(asUser(USER_A))).status).toBe(400);
  });
});

describe('POST /api/recipes/bulk-delete', () => {
  const bulkDelete = (user: string, body: unknown) =>
    api.post('/api/recipes/bulk-delete').set(asUser(user)).send(body as object);

  it('deletes the owned recipes and reports the rest as not found', async () => {
    insertImage('photo.png');
    insertImage('kept.png');
    const one = await createRecipe(api, USER_A, { imageUrl: '/api/images/photo.png' });
    const two = await createRecipe(api, USER_A, { imageUrl: '/api/images/photo.png' });
    const kept = await createRecipe(api, USER_A, { imageUrl: '/api/images/kept.png' });
    const foreign = await createRecipe(api, USER_B);
    insertRecipeRow({ id: 'legacy', userId: null });

    const res = await bulkDelete(USER_A, { ids: [one.id, two.id, ` ${one.id} `, foreign.id, 'legacy', 'missing', 7, ''] });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: { deleted: [one.id, two.id, 'legacy'], notFound: [foreign.id, 'missing'] },
    });
    const remaining = (db().prepare('SELECT id FROM recipes ORDER BY id').all() as { id: string }[]).map((r) => r.id);
    expect(remaining.sort()).toEqual([kept.id, foreign.id].sort());
    expect(imageExists('photo.png')).toBe(false);
    expect(imageExists('kept.png')).toBe(true);
    expect(db().prepare('SELECT COUNT(*) AS n FROM ingredients WHERE recipe_id IN (?, ?)').get(one.id, two.id)).toEqual({ n: 0 });
  });

  it.each([
    ['a missing ids array', {}, 400, 'Expected an "ids" array'],
    ['an empty selection', { ids: ['  ', 3] }, 400, 'No recipes selected'],
    ['more than 500 ids', { ids: Array.from({ length: 501 }, (_, i) => `id-${i}`) }, 413, 'Too many recipes in one request (max 500).'],
  ])('rejects %s', async (_label, body, status, error) => {
    await createRecipe(api, USER_A);
    const res = await bulkDelete(USER_A, body);
    expect(res.status).toBe(status);
    expect(res.body).toEqual({ success: false, error });
    expect(db().prepare('SELECT COUNT(*) AS n FROM recipes').get()).toEqual({ n: 1 });
  });

  it('rolls back and reports a database failure', async () => {
    const created = await createRecipe(api, USER_A);
    const reported = vi.spyOn(logger, 'error').mockImplementationOnce(() => {});
    db().exec(`CREATE TRIGGER fail_delete BEFORE DELETE ON recipes BEGIN SELECT RAISE(ABORT, 'locked'); END;`);
    try {
      const res = await bulkDelete(USER_A, { ids: [created.id] });
      expect(res.status).toBe(500);
      expect(res.body).toEqual({ success: false, error: 'Failed to delete recipes' });
      expect(reported).toHaveBeenCalledWith('Failed to delete recipes', expect.objectContaining({ count: 1 }));
    } finally {
      db().exec('DROP TRIGGER fail_delete');
    }
    expect(findOwnedRecipeId(db(), created.id, USER_A)).toBe(created.id);
  });
});

describe('serve with links', () => {
  it('stores links to own recipes and external pages and returns them with current titles', async () => {
    const salad = await createRecipe(api, USER_A, { title: 'Salad' });
    const res = await api
      .post('/api/recipes')
      .set(asUser(USER_A))
      .send(
        recipeInput({
          title: 'Steak',
          servedWith: [
            { recipeId: salad.id, title: 'stale title' },
            { url: 'https://example.com/fries', title: '  Fries  ' },
            { url: 'https://example.com/sauce' },
            { recipeId: salad.id },
            { url: 'javascript:alert(1)', title: 'bad' },
            'junk',
          ],
        })
      );

    expect(res.status).toBe(201);
    expect(res.body.data.servedWith).toEqual([
      { recipeId: salad.id, title: 'Salad' },
      { url: 'https://example.com/fries', title: 'Fries' },
      { url: 'https://example.com/sauce', title: 'https://example.com/sauce' },
    ]);

    await api.put(`/api/recipes/${salad.id}`).set(asUser(USER_A)).send(recipeInput({ title: 'Green salad' }));
    const list = (await api.get('/api/recipes').set(asUser(USER_A))).body.data;
    expect(list.find((r: any) => r.id === res.body.data.id).servedWith[0]).toEqual({
      recipeId: salad.id,
      title: 'Green salad',
    });
  });

  it("drops links to another user's recipes, unknown ids and the recipe itself", async () => {
    const foreign = await createRecipe(api, USER_B, { title: 'Secret' });
    const own = await createRecipe(api, USER_A, { title: 'Steak' });

    const res = await api
      .put(`/api/recipes/${own.id}`)
      .set(asUser(USER_A))
      .send(recipeInput({ title: 'Steak', servedWith: [{ recipeId: foreign.id }, { recipeId: 'missing' }, { recipeId: own.id }] }));

    expect(res.status).toBe(200);
    expect(res.body.data.servedWith).toBeUndefined();
    expect(db().prepare('SELECT served_with FROM recipes WHERE id = ?').get(own.id)).toEqual({ served_with: null });
  });

  it('hides a linked recipe once it is deleted', async () => {
    const salad = await createRecipe(api, USER_A, { title: 'Salad' });
    const steak = await createRecipe(api, USER_A, { title: 'Steak', servedWith: [{ recipeId: salad.id }] });
    await api.delete(`/api/recipes/${salad.id}`).set(asUser(USER_A));

    const res = await api.get(`/api/recipes/${steak.id}`).set(asUser(USER_A));
    expect(res.body.data.servedWith).toBeUndefined();
  });

  it('resolves links by title within an imported file before existing recipes', async () => {
    const existingSalad = await createRecipe(api, USER_A, { title: 'Salad' });
    await createRecipe(api, USER_A, { title: 'Bread' });

    const res = await api
      .post('/api/recipes/import')
      .set(asUser(USER_A))
      .send({
        recipes: [
          recipeInput({
            title: 'Steak',
            servedWith: [{ recipe: 'salad' }, { recipe: 'Bread' }, { recipe: 'Unknown' }, { url: 'https://example.com/a', title: 'A' }],
          }),
          recipeInput({ title: 'Salad' }),
        ],
      });

    expect(res.status).toBe(201);
    const list = (await api.get('/api/recipes').set(asUser(USER_A))).body.data;
    const steak = list.find((r: any) => r.title === 'Steak');
    const importedSalad = list.find((r: any) => r.title === 'Salad' && r.id !== existingSalad.id);
    const bread = list.find((r: any) => r.title === 'Bread');
    expect(steak.servedWith).toEqual([
      { recipeId: importedSalad.id, title: 'Salad' },
      { recipeId: bread.id, title: 'Bread' },
      { url: 'https://example.com/a', title: 'A' },
    ]);
  });

  it('keeps only external links when a shared recipe is copied to another user', async () => {
    const salad = await createRecipe(api, USER_A, { title: 'Salad' });
    const steak = await createRecipe(api, USER_A, {
      title: 'Steak',
      servedWith: [{ recipeId: salad.id }, { url: 'https://example.com/a', title: 'A' }],
    });

    const copyId = createRecipeForUser(db(), USER_B, loadRecipeDetail(db(), steak.id) as any);
    expect(loadRecipeDetail(db(), copyId!)?.servedWith).toEqual([{ url: 'https://example.com/a', title: 'A' }]);
  });
});

describe('POST /api/recipes/import', () => {
  it('imports the export envelope and counts skipped entries', async () => {
    const res = await api
      .post('/api/recipes/import')
      .set(asUser(USER_A))
      .send({ recipes: [recipeInput({ title: 'One' }), recipeInput({ title: 'Two' }), { title: '' }, 'junk', null] });

    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, data: { imported: 2, skipped: 3 } });
    const titles = (await api.get('/api/recipes').set(asUser(USER_A))).body.data.map((r: any) => r.title);
    expect(titles.sort()).toEqual(['One', 'Two']);
  });

  it('accepts a bare array', async () => {
    const res = await api.post('/api/recipes/import').set(asUser(USER_A)).send([recipeInput()]);
    expect(res.body.data).toEqual({ imported: 1, skipped: 0 });
  });

  it.each([
    ['not an array', { recipes: 'nope' }, 400, /recipes" array/],
    ['empty', { recipes: [] }, 400, /no recipes/],
    ['without valid recipes', [{ description: 'no title' }], 400, /No valid recipes/],
    ['too large', { recipes: Array.from({ length: 501 }, () => ({ title: 'x' })) }, 413, /max 500/],
  ])('rejects an import that is %s', async (_label, body, status, error) => {
    const res = await api.post('/api/recipes/import').set(asUser(USER_A)).send(body);
    expect(res.status).toBe(status);
    expect(res.body.error).toMatch(error);
    expect(db().prepare('SELECT COUNT(*) AS n FROM recipes').get()).toEqual({ n: 0 });
  });
});

describe('POST /api/recipes/from-url', () => {
  let fetchMock: MockInstance<typeof fetch>;

  beforeEach(() => {
    fetchMock = vi.spyOn(globalThis, 'fetch');
    vi.stubEnv('OPENAI_API_KEY', '');
    aiProvider.extractRecipe.mockReset();
  });

  afterEach(() => {
    fetchMock.mockRestore();
    vi.unstubAllEnvs();
  });

  it('returns a draft without saving anything', async () => {
    const page = `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe',
      name: 'Toast',
      recipeIngredient: ['2 slices bread'],
    })}</script>`;
    fetchMock.mockResolvedValue(new Response(page, { headers: { 'content-type': 'text/html' } }));

    const res = await api
      .post('/api/recipes/from-url')
      .set(asUser('importer-1'))
      .send({ url: 'https://example.com/toast' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      title: 'Toast',
      ingredients: [{ name: 'bread', amount: 2, unit: 'slice' }],
      sourceUrl: 'https://example.com/toast',
    });
    expect(res.body.meta).toEqual({ method: 'json-ld', aiUsed: false, aiAvailable: false });
    expect(db().prepare('SELECT COUNT(*) AS n FROM recipes').get()).toEqual({ n: 0 });
  });

  const articlePage = () =>
    new Response(
      `<html><head><title>Grandma's soup</title></head><body><article><h1>Grandma's soup</h1>
        <p>${'My grandmother made this soup every Sunday when we visited her in the countryside. '.repeat(4)}</p>
        <p>You need a litre of water and some salt. Boil the water, add the salt and serve.</p></article></body></html>`,
      { headers: { 'content-type': 'text/html' } }
    );
  const aiSoup = {
    isRecipe: true,
    notRecipeReason: null,
    title: "Grandma's soup",
    description: null,
    ingredients: ['1 l water', 'salt'],
    instructions: ['Boil the water.', 'Add the salt.'],
    prepTimeMinutes: null,
    cookTimeMinutes: null,
    totalTimeMinutes: null,
    servings: null,
    tags: [],
  };

  it('reads pages without structured data with the configured AI and says so', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    vi.stubEnv('OPENAI_MODEL', 'test-model');
    fetchMock.mockResolvedValue(articlePage());
    aiProvider.extractRecipe.mockResolvedValueOnce({ recipe: aiSoup, model: 'test-model' });

    const res = await api
      .post('/api/recipes/from-url')
      .set(asUser('importer-ai'))
      .send({ url: 'https://example.com/soup' });

    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ method: 'ai', aiUsed: true, aiAvailable: true });
    expect(res.body.data).toMatchObject({
      title: "Grandma's soup",
      ingredients: [{ name: 'water', amount: 1, unit: 'l' }, { name: 'salt' }],
      instructions: ['Boil the water.', 'Add the salt.'],
    });
    expect(aiProvider.extractRecipe).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'web-page', content: expect.stringContaining('litre of water') })
    );
    expect(aiProvider.options.at(-1)).toMatchObject({ apiKey: 'sk-test', model: 'test-model' });
  });

  it('imports again with AI on request, even when the structured data is complete', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    const page = `<script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe',
      name: 'Odd soup',
      recipeIngredient: ['water'],
      recipeInstructions: 'Boil.',
    })}</script>`;
    const html = (await articlePage().text()).replace('</head>', `${page}</head>`);
    fetchMock.mockResolvedValue(new Response(html, { headers: { 'content-type': 'text/html' } }));
    aiProvider.extractRecipe.mockResolvedValueOnce({ recipe: aiSoup, model: 'test-model' });
    const info = vi.spyOn(logger, 'info');

    const res = await api
      .post('/api/recipes/from-url')
      .set(asUser('importer-force'))
      .send({ url: 'https://example.com/soup', forceAi: true });

    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ method: 'ai', aiUsed: true, aiAvailable: true });
    expect(res.body.data).toMatchObject({ title: "Grandma's soup", instructions: ['Boil the water.', 'Add the salt.'] });
    expect(info).toHaveBeenCalledWith(
      'recipe_import.ai_fallback',
      expect.objectContaining({ aiRequested: true, ai: expect.objectContaining({ fallbackReason: 'user_requested' }) })
    );
    info.mockRestore();
  });

  it('answers 503 ai_unavailable for an AI request when no key is configured', async () => {
    fetchMock.mockResolvedValue(articlePage());

    const res = await api
      .post('/api/recipes/from-url')
      .set(asUser('importer-force-no-ai'))
      .send({ url: 'https://example.com/soup', forceAi: true });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('ai_unavailable');
  });

  it('answers 503 ai_unavailable when the AI provider is down', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    fetchMock.mockResolvedValue(articlePage());
    aiProvider.extractRecipe.mockRejectedValueOnce(new AiProviderError('unavailable', 'down'));

    const res = await api
      .post('/api/recipes/from-url')
      .set(asUser('importer-ai-down'))
      .send({ url: 'https://example.com/soup' });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('ai_unavailable');
  });

  it('does not use AI when no OpenAI key is configured', async () => {
    fetchMock.mockResolvedValue(articlePage());

    const res = await api
      .post('/api/recipes/from-url')
      .set(asUser('importer-no-ai'))
      .send({ url: 'https://example.com/soup' });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('no_recipe_found');
    expect(aiProvider.extractRecipe).not.toHaveBeenCalled();
  });

  describe('for a user without AI entitlements', () => {
    let restorePolicy: () => void;
    beforeEach(() => {
      vi.stubEnv('OPENAI_API_KEY', 'sk-test');
      restorePolicy = setAiEntitlementPolicy(() => false);
    });
    afterEach(() => restorePolicy());

    it('skips the AI fallback and does not offer a retry', async () => {
      fetchMock.mockResolvedValue(articlePage());

      const res = await api
        .post('/api/recipes/from-url')
        .set(asUser('importer-free'))
        .send({ url: 'https://example.com/soup' });

      expect(res.status).toBe(422);
      expect(res.body.code).toBe('no_recipe_found');
      expect(aiProvider.extractRecipe).not.toHaveBeenCalled();
    });

    it('ignores an AI request and returns the regular import', async () => {
      const page = `<script type="application/ld+json">${JSON.stringify({
        '@type': 'Recipe',
        name: 'Toast',
        recipeIngredient: ['2 slices bread'],
      })}</script>`;
      fetchMock.mockResolvedValue(new Response(page, { headers: { 'content-type': 'text/html' } }));

      const res = await api
        .post('/api/recipes/from-url')
        .set(asUser('importer-free-force'))
        .send({ url: 'https://example.com/toast', forceAi: true });

      expect(res.status).toBe(200);
      expect(res.body.meta).toEqual({ method: 'json-ld', aiUsed: false, aiAvailable: false });
      expect(aiProvider.extractRecipe).not.toHaveBeenCalled();
    });
  });

  it('keeps the AI fallback but hides the retry when only the fallback is entitled', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    const restore = setAiEntitlementPolicy((_user, feature) => feature === 'url_import_fallback');
    fetchMock.mockResolvedValue(articlePage());
    aiProvider.extractRecipe.mockResolvedValueOnce({ recipe: aiSoup, model: 'test-model' });

    const res = await api
      .post('/api/recipes/from-url')
      .set(asUser('importer-fallback-only'))
      .send({ url: 'https://example.com/soup' });
    restore();

    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ method: 'ai', aiUsed: true, aiAvailable: false });
  });

  it('requires a url', async () => {
    const res = await api.post('/api/recipes/from-url').set(asUser('importer-2')).send({ url: '  ' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('missing_url');
  });

  it('maps import errors to their status and code', async () => {
    const res = await api
      .post('/api/recipes/from-url')
      .set(asUser('importer-3'))
      .send({ url: 'http://127.0.0.1/' });
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, error: 'That address is not reachable', code: 'blocked_address' });
  });

  it('hides unexpected errors behind a 500', async () => {
    const broken = new ReadableStream({
      pull(controller) {
        controller.error(new Error('stream broke'));
      },
    });
    fetchMock.mockResolvedValue(new Response(broken, { headers: { 'content-type': 'text/html' } }));
    vi.spyOn(logger, 'error').mockImplementationOnce(() => {});

    const res = await api
      .post('/api/recipes/from-url')
      .set(asUser('importer-4'))
      .send({ url: 'https://example.com/' });
    expect(res.status).toBe(500);
    expect(res.body.code).toBe('unknown');
  });

  it('rate-limits each user to 10 imports a minute', async () => {
    const attempt = (user: string) =>
      api.post('/api/recipes/from-url').set(asUser(user)).send({ url: 'ftp://example.com' });

    for (let i = 0; i < 10; i += 1) {
      expect((await attempt('busy-user')).status).toBe(400);
    }
    const limited = await attempt('busy-user');
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('rate_limited');
    expect((await attempt('other-user')).status).toBe(400);
  });
});

describe('POST /api/recipes/from-url with YouTube links', () => {
  let fetchMock: MockInstance<typeof fetch>;
  const recipePage = `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe',
    name: 'Shakshuka',
    recipeIngredient: ['4 eggs', '400 g tomatoes'],
    recipeInstructions: 'Simmer the tomatoes, then poach the eggs.',
  })}</script>`;
  const longDescription =
    'Today we cook a cosy one-pan shakshuka. You need 4 eggs and 400 g of tomatoes. Simmer the tomatoes for ten minutes, then poach the eggs in the sauce.';

  const videoResponse = (id: string, description: string) =>
    new Response(
      JSON.stringify({
        items: [
          {
            id,
            snippet: {
              title: 'Easy shakshuka',
              description,
              channelTitle: 'Cook With Ana',
              thumbnails: { high: { url: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` } },
            },
            status: { privacyStatus: 'public' },
          },
        ],
      }),
      { headers: { 'content-type': 'application/json' } }
    );

  /** Answers the YouTube API with `description` and any other address with the recipe page. */
  const serve = (id: string, description: string) =>
    fetchMock.mockImplementation(async (input) =>
      String(input).startsWith('https://www.googleapis.com/youtube/v3/videos')
        ? videoResponse(id, description)
        : new Response(recipePage, { headers: { 'content-type': 'text/html' } })
    );

  const importLink = (user: string, body: Record<string, unknown>) =>
    api.post('/api/recipes/from-url').set(asUser(user)).send(body);

  beforeEach(() => {
    fetchMock = vi.spyOn(globalThis, 'fetch');
    vi.stubEnv('YOUTUBE_API_KEY', 'yt-test-key');
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    aiProvider.extractRecipe.mockReset();
  });

  afterEach(() => {
    fetchMock.mockRestore();
    vi.unstubAllEnvs();
  });

  it('imports the recipe page linked in the description without AI', async () => {
    serve('aaaaaaaaaa1', `Full recipe: https://cooking.example/shakshuka\nFollow me https://instagram.com/ana`);

    const res = await importLink('yt-site', { url: 'https://youtu.be/aaaaaaaaaa1' });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      title: 'Shakshuka',
      sourceUrl: 'https://www.youtube.com/watch?v=aaaaaaaaaa1',
      videoUrl: 'https://www.youtube.com/watch?v=aaaaaaaaaa1',
      sourceName: 'Cook With Ana',
    });
    expect(res.body.meta).toMatchObject({
      source: 'youtube',
      method: 'youtube-website',
      aiUsed: false,
      aiCredits: 0,
      recipePageUrl: 'https://cooking.example/shakshuka',
      video: { title: 'Easy shakshuka', channelTitle: 'Cook With Ana' },
    });
    expect(String(fetchMock.mock.calls[0][0])).toContain('key=yt-test-key');
    expect(fetchMock.mock.calls.some(([input]) => String(input).includes('instagram.com'))).toBe(false);
    expect(aiProvider.extractRecipe).not.toHaveBeenCalled();
    expect(db().prepare('SELECT COUNT(*) AS n FROM recipes').get()).toEqual({ n: 0 });
  });

  it('asks before letting the AI read the description, then reads it once confirmed', async () => {
    serve('bbbbbbbbbb2', longDescription);
    aiProvider.extractRecipe.mockResolvedValueOnce({
      model: 'test-model',
      recipe: {
        isRecipe: true,
        notRecipeReason: null,
        title: 'Shakshuka',
        description: null,
        ingredients: ['4 eggs', '400 g tomatoes'],
        instructions: ['Simmer the tomatoes.', 'Poach the eggs.'],
        prepTimeMinutes: null,
        cookTimeMinutes: null,
        totalTimeMinutes: null,
        servings: null,
        tags: [],
      },
    });

    const first = await importLink('yt-ai', { url: 'https://www.youtube.com/shorts/bbbbbbbbbb2' });
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      success: true,
      data: null,
      meta: { source: 'youtube', aiConfirmationRequired: true, aiCredits: 1 },
    });
    expect(aiProvider.extractRecipe).not.toHaveBeenCalled();

    const second = await importLink('yt-ai', { url: 'https://www.youtube.com/shorts/bbbbbbbbbb2', useAi: true });
    expect(second.status).toBe(200);
    expect(second.body.data).toMatchObject({
      title: 'Shakshuka',
      ingredients: [
        { name: 'eggs', amount: 4 },
        { name: 'tomatoes', amount: 400, unit: 'g' },
      ],
      sourceName: 'Cook With Ana',
      imageUrl: 'https://i.ytimg.com/vi/bbbbbbbbbb2/hqdefault.jpg',
    });
    expect(second.body.meta).toMatchObject({ method: 'youtube-ai', aiUsed: true, aiCredits: 1 });
    expect(second.body.meta.missing).toEqual(expect.arrayContaining(['description', 'time', 'servings']));
    expect(aiProvider.extractRecipe).toHaveBeenCalledWith(
      expect.objectContaining({ source: 'video-description', content: expect.stringContaining('poach the eggs') })
    );
    // The video was cached after the first request: no second API call.
    expect(fetchMock.mock.calls.filter(([input]) => String(input).includes('googleapis'))).toHaveLength(1);
    expect(db().prepare('SELECT COUNT(*) AS n FROM recipes').get()).toEqual({ n: 0 });
  });

  it('answers 422 insufficient_description when the AI finds no recipe, saving nothing', async () => {
    serve('ccccccccc_3', longDescription);
    aiProvider.extractRecipe.mockResolvedValueOnce({
      model: 'test-model',
      recipe: { isRecipe: false, notRecipeReason: 'vlog', title: '', ingredients: [], instructions: [], tags: [] },
    });

    const res = await importLink('yt-not-recipe', { url: 'https://www.youtube.com/watch?v=ccccccccc_3', useAi: true });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('insufficient_description');
    expect(db().prepare('SELECT COUNT(*) AS n FROM recipes').get()).toEqual({ n: 0 });
  });

  it('answers 503 youtube_unavailable when no API key is configured', async () => {
    vi.stubEnv('YOUTUBE_API_KEY', '');

    const res = await importLink('yt-no-key', { url: 'https://youtu.be/ddddddddd-4' });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('youtube_unavailable');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 400 invalid_url for a YouTube link without a video', async () => {
    const res = await importLink('yt-bad', { url: 'https://www.youtube.com/@cookwithana' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('invalid_url');
  });

  it('answers 503 ai_unavailable when the user is not entitled to the AI step', async () => {
    serve('eeeeeeeeee5', longDescription);
    const restore = setAiEntitlementPolicy((_user, feature) => feature !== 'youtube_import');
    try {
      const res = await importLink('yt-not-entitled', { url: 'https://youtu.be/eeeeeeeeee5', useAi: true });
      expect(res.status).toBe(503);
      expect(res.body.code).toBe('ai_unavailable');
      expect(aiProvider.extractRecipe).not.toHaveBeenCalled();
    } finally {
      restore();
    }
  });

  it('warns about a recipe already saved from the same video', async () => {
    serve('ffffffffff6', 'Recipe: https://cooking.example/shakshuka');
    const saved = await createRecipe(api, USER_A, {
      title: 'My shakshuka',
      videoUrl: 'https://youtu.be/ffffffffff6',
    });

    const mine = await importLink(USER_A, { url: 'https://www.youtube.com/watch?v=ffffffffff6' });
    expect(mine.body.meta.duplicate).toEqual({ id: saved.id, title: 'My shakshuka' });

    const someoneElse = await importLink(USER_B, { url: 'https://www.youtube.com/watch?v=ffffffffff6' });
    expect(someoneElse.body.meta).not.toHaveProperty('duplicate');
  });

  it('maps an exhausted YouTube quota to youtube_quota', async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 403, errors: [{ reason: 'quotaExceeded' }] } }), { status: 403 })
    );

    const res = await importLink('yt-quota', { url: 'https://youtu.be/ggggggggg77' });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('youtube_quota');
  });
});

describe('recipe source name', () => {
  it('stores the source name with its source link and keeps it through edits', async () => {
    const input = { sourceUrl: 'https://www.youtube.com/watch?v=aaaaaaaaaa1', sourceName: '  Cook   With Ana ' };
    const created = await createRecipe(api, USER_A, input);
    expect(created.sourceName).toBe('Cook With Ana');

    await api.put(`/api/recipes/${created.id}`).set(asUser(USER_A)).send(recipeInput({ ...input, title: 'Edited' }));
    const detail = await api.get(`/api/recipes/${created.id}`).set(asUser(USER_A));
    expect(detail.body.data).toMatchObject({ title: 'Edited', sourceName: 'Cook With Ana' });
    const list = await api.get('/api/recipes').set(asUser(USER_A));
    expect(list.body.data[0].sourceName).toBe('Cook With Ana');
  });

  it('drops a source name without a source link', async () => {
    const created = await createRecipe(api, USER_A, { sourceName: 'Somebody' });
    expect(created).not.toHaveProperty('sourceName');
  });
});

describe('POST /api/recipes/from-photo', () => {
  const PHOTO = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const aiPancakes = {
    isRecipe: true,
    notRecipeReason: null,
    title: 'Naleśniki',
    description: null,
    ingredients: ['500 ml mleka', '2 jajka'],
    instructions: ['Wymieszaj składniki.', 'Smaż na patelni.'],
    prepTimeMinutes: 10,
    cookTimeMinutes: null,
    totalTimeMinutes: null,
    servings: 4,
    tags: [],
  };
  const send = (user: string, body: Buffer | string = PHOTO, type = 'image/jpeg') =>
    api.post('/api/recipes/from-photo').set(asUser(user)).set('Content-Type', type).send(body);

  beforeEach(() => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    aiProvider.extractRecipe.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('sends the photo to the AI and returns a draft without saving anything', async () => {
    aiProvider.extractRecipe.mockResolvedValueOnce({
      recipe: aiPancakes,
      model: 'test-model',
      usage: { inputTokens: 1200, outputTokens: 150 },
    });
    const info = vi.spyOn(logger, 'info');

    const res = await send('photo-1');

    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ method: 'ai', aiUsed: true });
    expect(res.body.data).toEqual({
      title: 'Naleśniki',
      ingredients: [
        { name: 'mleka', amount: 500, unit: 'ml' },
        { name: 'jajka', amount: 2, unit: '' },
      ],
      instructions: ['Wymieszaj składniki.', 'Smaż na patelni.'],
      prepTime: 10,
      servings: 4,
    });
    expect(aiProvider.extractRecipe).toHaveBeenCalledWith({
      source: 'photo',
      images: [{ mimeType: 'image/jpeg', data: PHOTO }],
    });
    expect(info).toHaveBeenCalledWith(
      'recipe_photo_import.succeeded',
      expect.objectContaining({
        photo: { mimeType: 'image/jpeg', bytes: PHOTO.length },
        ai: { model: 'test-model', usage: { inputTokens: 1200, outputTokens: 150 } },
      })
    );
    expect(db().prepare('SELECT COUNT(*) AS n FROM recipes').get()).toEqual({ n: 0 });
    expect(db().prepare('SELECT COUNT(*) AS n FROM recipe_images').get()).toEqual({ n: 0 });
    info.mockRestore();
  });

  it('answers 422 no_recipe_found when the photo shows no recipe', async () => {
    aiProvider.extractRecipe.mockResolvedValueOnce({
      recipe: { ...aiPancakes, isRecipe: false, notRecipeReason: 'a photo of a cat', ingredients: [], instructions: [] },
      model: 'test-model',
    });
    const warn = vi.spyOn(logger, 'warn');

    const res = await send('photo-cat');

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('no_recipe_found');
    expect(warn).toHaveBeenCalledWith(
      'recipe_photo_import.failed',
      expect.objectContaining({
        code: 'no_recipe_found',
        details: { reason: 'ai_not_a_recipe', notRecipeReason: 'a photo of a cat' },
      })
    );
    warn.mockRestore();
  });

  it('answers 422 when the AI reads neither ingredients nor steps', async () => {
    aiProvider.extractRecipe.mockResolvedValueOnce({
      recipe: { ...aiPancakes, ingredients: [], instructions: [] },
      model: 'test-model',
    });

    const res = await send('photo-empty');

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('no_recipe_found');
  });

  it('answers 503 ai_unavailable when the AI provider fails', async () => {
    aiProvider.extractRecipe.mockRejectedValueOnce(new AiProviderError('timeout', 'too slow'));
    const warn = vi.spyOn(logger, 'warn');

    const res = await send('photo-down');

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('ai_unavailable');
    expect(warn).toHaveBeenCalledWith(
      'recipe_photo_import.failed',
      expect.objectContaining({ code: 'ai_unavailable', details: { ai: { code: 'timeout', message: 'too slow' } } })
    );
    warn.mockRestore();
  });

  it('answers 503 ai_unavailable when no AI is configured', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');

    const res = await send('photo-no-ai');

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('ai_unavailable');
  });

  it('reports unexpected errors and hides them behind a 500', async () => {
    aiProvider.extractRecipe.mockRejectedValueOnce(new Error('bug'));
    const error = vi.spyOn(logger, 'error').mockImplementationOnce(() => {});

    const res = await send('photo-bug');

    expect(res.status).toBe(500);
    expect(res.body.code).toBe('unknown');
    expect(error).toHaveBeenCalledWith('recipe_photo_import.failed', expect.objectContaining({ code: 'unknown' }));
  });

  it('refuses users who are not entitled to the feature, without calling the AI', async () => {
    const restore = setAiEntitlementPolicy((_user, feature) => feature !== 'photo_import');

    const res = await send('photo-free');
    restore();

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('ai_not_entitled');
    expect(aiProvider.extractRecipe).not.toHaveBeenCalled();
  });

  it('rejects unsupported types and empty bodies', async () => {
    const svg = await send('photo-svg', '<svg/>', 'image/svg+xml');
    expect(svg.status).toBe(415);
    expect(svg.body.code).toBe('unsupported_type');

    const empty = await send('photo-void', Buffer.alloc(0));
    expect(empty.status).toBe(400);
    expect(empty.body.code).toBe('empty');
    expect(aiProvider.extractRecipe).not.toHaveBeenCalled();
  });

  it('rejects photos over 10 MB', async () => {
    const res = await send('photo-huge', Buffer.alloc(10 * 1024 * 1024 + 1));
    expect(res.status).toBe(413);
    expect(aiProvider.extractRecipe).not.toHaveBeenCalled();
  });

  it('rate-limits each user to 5 photos a minute', async () => {
    aiProvider.extractRecipe.mockResolvedValue({ recipe: aiPancakes, model: 'test-model' });

    for (let i = 0; i < 5; i += 1) {
      expect((await send('photo-busy')).status).toBe(200);
    }
    const limited = await send('photo-busy');
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('rate_limited');
    expect(aiProvider.extractRecipe).toHaveBeenCalledTimes(5);
    expect((await send('photo-other')).status).toBe(200);
  });
});

describe('POST /api/recipes/image-suggestions', () => {
  let fetchMock: MockInstance<typeof fetch>;
  const photoPage = (image: string | null, title = 'Page') =>
    new Response(
      `<html><head><title>${title}</title>${
        image ? `<meta property="og:image" content="${image}">` : ''
      }</head><body>Food</body></html>`,
      { headers: { 'content-type': 'text/html' } }
    );
  const pages: Record<string, () => Response> = {
    'https://source.example/soup': () => photoPage('/img/source.jpg', 'Source soup'),
    'https://a.example/tomato-soup': () => photoPage('https://cdn.a.example/soup.jpg', 'Soup A'),
    'https://b.example/soup': () => photoPage('https://cdn.b.example/soup.webp', 'Soup B'),
    'https://c.example/no-photo': () => photoPage(null),
    'https://d.example/same-photo': () => photoPage('https://cdn.a.example/soup.jpg'),
  };
  const send = (user: string, body: Record<string, unknown>) =>
    api.post('/api/recipes/image-suggestions').set(asUser(user)).send(body);

  beforeEach(() => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    aiProvider.findDishPages.mockReset();
    fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const page = pages[String(input)];
      return page ? page() : new Response('missing', { status: 404 });
    });
  });

  afterEach(() => {
    fetchMock.mockRestore();
    vi.unstubAllEnvs();
  });

  it('suggests the source page photo first, then photos of pages the AI search found', async () => {
    aiProvider.findDishPages.mockResolvedValueOnce({
      pages: [
        { url: 'https://a.example/tomato-soup', title: 'Cited A' },
        { url: 'https://c.example/no-photo' },
        { url: 'https://source.example/soup' },
        { url: 'https://gone.example/404' },
        { url: 'https://d.example/same-photo' },
        { url: 'https://b.example/soup' },
      ],
      model: 'test-model',
      usage: { inputTokens: 300, outputTokens: 80 },
    });
    const info = vi.spyOn(logger, 'info');

    const res = await send('img-1', {
      title: '  Tomato   soup ',
      description: 'Creamy',
      ingredients: ['tomatoes', 42, '  basil '],
      sourceUrl: 'https://source.example/soup',
    });

    expect(res.status).toBe(200);
    expect(res.body.meta).toEqual({ aiUsed: true });
    expect(res.body.data.candidates).toEqual([
      {
        imageUrl: 'https://source.example/img/source.jpg',
        pageUrl: 'https://source.example/soup',
        pageTitle: 'Source soup',
        origin: 'source',
      },
      {
        imageUrl: 'https://cdn.a.example/soup.jpg',
        pageUrl: 'https://a.example/tomato-soup',
        pageTitle: 'Soup A',
        origin: 'web',
      },
      {
        imageUrl: 'https://cdn.b.example/soup.webp',
        pageUrl: 'https://b.example/soup',
        pageTitle: 'Soup B',
        origin: 'web',
      },
    ]);
    expect(aiProvider.findDishPages).toHaveBeenCalledWith({
      title: 'Tomato soup',
      description: 'Creamy',
      ingredients: ['tomatoes', 'basil'],
    });
    // The source page is fetched once, not again as a search result.
    expect(fetchMock.mock.calls.filter(([url]) => String(url) === 'https://source.example/soup')).toHaveLength(1);
    expect(info).toHaveBeenCalledWith(
      'recipe_image_search.succeeded',
      expect.objectContaining({
        candidates: 3,
        ai: expect.objectContaining({ model: 'test-model', pagesFound: 6 }),
        pages: expect.arrayContaining([
          { host: 'c.example', origin: 'web', outcome: 'no_photo' },
          { host: 'gone.example', origin: 'web', outcome: 'failed', code: 'fetch_failed' },
          { host: 'd.example', origin: 'web', outcome: 'duplicate' },
        ]),
      })
    );
    expect(db().prepare('SELECT COUNT(*) AS n FROM recipes').get()).toEqual({ n: 0 });
    info.mockRestore();
  });

  it('still suggests the source page photo to users without the AI entitlement', async () => {
    const restore = setAiEntitlementPolicy((_user, feature) => feature !== 'image_search');

    const withSource = await send('img-free', { title: 'Soup', sourceUrl: 'https://source.example/soup' });
    const withoutSource = await send('img-free', { title: 'Soup' });
    restore();

    expect(withSource.status).toBe(200);
    expect(withSource.body.meta).toEqual({ aiUsed: false });
    expect(withSource.body.data.candidates).toHaveLength(1);
    expect(withoutSource.status).toBe(403);
    expect(withoutSource.body.code).toBe('ai_not_entitled');
    expect(aiProvider.findDishPages).not.toHaveBeenCalled();
  });

  it('keeps the source photo when the AI search fails, and answers 503 when nothing else is left', async () => {
    aiProvider.findDishPages.mockRejectedValue(new AiProviderError('rate_limited', 'slow down'));

    const withSource = await send('img-ai-down', { title: 'Soup', sourceUrl: 'https://source.example/soup' });
    expect(withSource.status).toBe(200);
    expect(withSource.body.data.candidates.map((c: { origin: string }) => c.origin)).toEqual(['source']);
    expect(withSource.body.meta).toEqual({ aiUsed: false });

    const warn = vi.spyOn(logger, 'warn');
    const withoutSource = await send('img-ai-down', { title: 'Soup' });
    expect(withoutSource.status).toBe(503);
    expect(withoutSource.body.code).toBe('ai_unavailable');
    expect(warn).toHaveBeenCalledWith(
      'recipe_image_search.failed',
      expect.objectContaining({ code: 'ai_unavailable', details: { ai: { code: 'rate_limited', message: 'slow down' } } })
    );
    warn.mockRestore();
  });

  it('answers 503 ai_unavailable without a source page when no AI is configured', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');

    const res = await send('img-no-ai', { title: 'Soup' });

    expect(res.status).toBe(503);
    expect(res.body.code).toBe('ai_unavailable');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 422 no_image_found when no page has a photo', async () => {
    aiProvider.findDishPages.mockResolvedValueOnce({
      pages: [{ url: 'https://c.example/no-photo' }],
      model: 'test-model',
    });

    const res = await send('img-none', { title: 'Soup' });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe('no_image_found');
  });

  it('requires a title', async () => {
    const res = await send('img-untitled', { title: '   ' });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('missing_title');
    expect(aiProvider.findDishPages).not.toHaveBeenCalled();
  });

  it('rate-limits each user to 5 searches a minute', async () => {
    aiProvider.findDishPages.mockResolvedValue({
      pages: [{ url: 'https://a.example/tomato-soup' }],
      model: 'test-model',
    });

    for (let i = 0; i < 5; i += 1) {
      expect((await send('img-busy', { title: 'Soup' })).status).toBe(200);
    }
    const limited = await send('img-busy', { title: 'Soup' });
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('rate_limited');
    expect(aiProvider.findDishPages).toHaveBeenCalledTimes(5);
  });
});

describe('recipe calories', () => {
  it('stores whole kilocalories per serving and drops implausible values', async () => {
    const created = await createRecipe(api, USER_A, { calories: '349.6' });
    expect(created.calories).toBe(350);

    const updated = await api
      .put(`/api/recipes/${created.id}`)
      .set(asUser(USER_A))
      .send(recipeInput({ calories: 999_999 }));
    expect(updated.body.data.calories).toBeUndefined();

    await api.put(`/api/recipes/${created.id}`).set(asUser(USER_A)).send(recipeInput({ calories: 420 }));
    const list = await api.get('/api/recipes').set(asUser(USER_A));
    expect(list.body.data[0].calories).toBe(420);
  });
});

describe('POST /api/recipes/calorie-estimate', () => {
  const send = (user: string, body: Record<string, unknown>) =>
    api.post('/api/recipes/calorie-estimate').set(asUser(user)).send(body);
  const estimate = (totalCalories: number | null, servings: number | null = null) => ({
    estimate: { totalCalories, servings },
    model: 'test-model',
    usage: { inputTokens: 100, outputTokens: 10 },
  });

  beforeEach(() => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    aiProvider.estimateCalories.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('estimates a draft per serving without saving anything', async () => {
    aiProvider.estimateCalories.mockResolvedValueOnce(estimate(2000, 2));

    const res = await send('cal-draft', {
      title: ' Pancakes ',
      servings: 4,
      ingredients: [
        { name: 'Flour', amount: 200, unit: 'g' },
        { name: 'Salt', amount: 0, unit: '' },
        { name: '  ', amount: 1, unit: 'g' },
      ],
    });

    expect(res.status).toBe(200);
    // The recipe's own servings win over the model's guess.
    expect(res.body.data).toEqual({ caloriesPerServing: 500, totalCalories: 2000, servings: 4 });
    expect(aiProvider.estimateCalories).toHaveBeenCalledWith({
      title: 'Pancakes',
      servings: 4,
      ingredients: ['200 g Flour', 'Salt'],
    });
    expect(db().prepare('SELECT COUNT(*) AS n FROM recipes').get()).toEqual({ n: 0 });
  });

  it("uses the model's servings when the recipe states none", async () => {
    aiProvider.estimateCalories.mockResolvedValueOnce(estimate(1500, 3));

    const res = await send('cal-guess', { title: 'Soup', ingredients: [{ name: 'Water', amount: 1, unit: 'l' }] });

    expect(res.body.data).toEqual({ caloriesPerServing: 500, totalCalories: 1500, servings: 3 });
  });

  it("stores the estimate on the user's saved recipe and logs the outcome", async () => {
    const recipe = await createRecipe(api, USER_A);
    aiProvider.estimateCalories.mockResolvedValueOnce(estimate(1200));
    const info = vi.spyOn(logger, 'info');

    const res = await send(USER_A, { recipeId: recipe.id });

    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ caloriesPerServing: 300, servings: 4, recipe: { id: recipe.id, calories: 300 } });
    expect(loadRecipeDetail(db(), recipe.id)?.calories).toBe(300);
    expect(info).toHaveBeenCalledWith(
      'calorie_estimate.succeeded',
      expect.objectContaining({ saved: true, ingredients: 2, caloriesPerServing: 300, model: 'test-model' })
    );
    info.mockRestore();
  });

  it('keeps the recipe in its place in the newest-first list', async () => {
    const older = await createRecipe(api, USER_A, { title: 'Older' });
    db().prepare('UPDATE recipes SET updated_at = ? WHERE id = ?').run('2020-01-01T00:00:00.000Z', older.id);
    await createRecipe(api, USER_A, { title: 'Newer' });
    aiProvider.estimateCalories.mockResolvedValueOnce(estimate(1200, 4));

    const res = await send(USER_A, { recipeId: older.id });

    expect(res.body.data.recipe.updatedAt).toBe('2020-01-01T00:00:00.000Z');
    const list = await api.get('/api/recipes').set(asUser(USER_A));
    expect(list.body.data.map((r: any) => r.title)).toEqual(['Newer', 'Older']);
  });
  it("does not touch another user's recipe", async () => {
    const recipe = await createRecipe(api, USER_A);

    const res = await send(USER_B, { recipeId: recipe.id });

    expect(res.status).toBe(404);
    expect(aiProvider.estimateCalories).not.toHaveBeenCalled();
  });

  it('requires ingredients', async () => {
    const res = await send('cal-empty', { title: 'Soup', ingredients: [] });

    expect(res.status).toBe(400);
    expect(res.body.code).toBe('missing_ingredients');
  });

  it('answers 403 without the AI entitlement and 503 when no AI is configured', async () => {
    const restore = setAiEntitlementPolicy((_user, feature) => feature !== 'calorie_estimate');
    const denied = await send('cal-free', { recipeId: 'x' });
    restore();
    expect(denied.status).toBe(403);
    expect(denied.body.code).toBe('ai_not_entitled');

    vi.stubEnv('OPENAI_API_KEY', '');
    const off = await send('cal-off', { title: 'Soup', ingredients: [{ name: 'Water', amount: 1, unit: 'l' }] });
    expect(off.status).toBe(503);
    expect(off.body.code).toBe('ai_unavailable');
    expect(aiProvider.estimateCalories).not.toHaveBeenCalled();
  });

  it.each([
    ['no estimate', () => Promise.resolve(estimate(null)), 422, 'no_estimate'],
    ['unreadable output', () => Promise.reject(new AiProviderError('invalid_output', 'bad')), 422, 'no_estimate'],
    ['an outage', () => Promise.reject(new AiProviderError('timeout', 'slow')), 503, 'ai_unavailable'],
  ])('reports %s', async (_label, result, status, code) => {
    const recipe = await createRecipe(api, USER_A);
    aiProvider.estimateCalories.mockImplementationOnce(result);

    const res = await send(USER_A, { recipeId: recipe.id });

    expect(res.status).toBe(status);
    expect(res.body.code).toBe(code);
    expect(loadRecipeDetail(db(), recipe.id)?.calories).toBeUndefined();
  });

  it('rate-limits each user to 10 estimates a minute', async () => {
    aiProvider.estimateCalories.mockResolvedValue(estimate(800, 2));
    const body = { title: 'Soup', ingredients: [{ name: 'Water', amount: 1, unit: 'l' }] };

    for (let i = 0; i < 10; i += 1) {
      expect((await send('cal-busy', body)).status).toBe(200);
    }
    const limited = await send('cal-busy', body);
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('rate_limited');
  });
});

describe('recipe helpers', () => {
  it('createRecipeForUser saves valid input and rejects input without a title', () => {
    expect(createRecipeForUser(db(), USER_A, { title: ' ' })).toBeNull();

    const id = createRecipeForUser(db(), USER_A, recipeInput({ title: 'Helper' })) as string;
    expect(loadRecipeDetail(db(), id)).toMatchObject({ title: 'Helper', ingredients: [{}, {}] });
  });

  it('loadRecipeDetail returns null for an unknown id and orders steps', () => {
    expect(loadRecipeDetail(db(), 'missing')).toBeNull();

    const id = createRecipeForUser(db(), USER_A, recipeInput({ instructions: ['a', 'b', 'c'] })) as string;
    expect(loadRecipeDetail(db(), id)?.instructions).toEqual(['a', 'b', 'c']);
  });

  it('loadRecipeDetail ignores malformed stored tags', () => {
    insertRecipeRow({ id: 'bad-tags', tags: 'not json' });
    insertRecipeRow({ id: 'object-tags', tags: '{"a":1}' });
    expect(loadRecipeDetail(db(), 'bad-tags')?.tags).toBeUndefined();
    expect(loadRecipeDetail(db(), 'object-tags')?.tags).toBeUndefined();
  });

  it('findOwnedRecipeId honours ownership and legacy rows', () => {
    const id = createRecipeForUser(db(), USER_A, recipeInput()) as string;
    insertRecipeRow({ id: 'legacy', userId: null });

    expect(findOwnedRecipeId(db(), id, USER_A)).toBe(id);
    expect(findOwnedRecipeId(db(), id, USER_B)).toBeNull();
    expect(findOwnedRecipeId(db(), 'legacy', USER_B)).toBe('legacy');
    expect(findOwnedRecipeId(db(), 'missing', USER_A)).toBeNull();
  });

  it('toRecipeSummaries handles no rows and groups ingredients per recipe', () => {
    expect(toRecipeSummaries(db(), [])).toEqual([]);

    const one = createRecipeForUser(db(), USER_A, recipeInput({ title: 'One' })) as string;
    const two = createRecipeForUser(
      db(),
      USER_A,
      recipeInput({ title: 'Two', ingredients: [{ name: 'Rice', amount: 1, unit: 'cup' }], instructions: ['x', 'y'] })
    ) as string;
    const rows = db().prepare('SELECT * FROM recipes WHERE id IN (?, ?) ORDER BY title').all(one, two) as any[];

    const summaries = toRecipeSummaries(db(), rows);
    expect(summaries.map((s) => [s.title, s.ingredients.length, s.instructions])).toEqual([
      ['One', 2, ['Mix everything', 'Fry on a hot pan']],
      ['Two', 1, ['x', 'y']],
    ]);
  });
});
