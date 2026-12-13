import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Api, asUser, createRecipe, db, setupApi, USER_A, USER_B } from './helpers.js';

let api: Api;

beforeAll(async () => {
  api = await setupApi();
});

beforeEach(() => {
  db().exec('DELETE FROM grocery_items; DELETE FROM grocery_lists; DELETE FROM recipes; DELETE FROM ingredient_catalog;');
});

const addItems = (items: unknown, user = USER_A) =>
  api.post('/api/grocery/items').set(asUser(user)).send({ items });

const itemsOf = async (user = USER_A) =>
  (await api.get('/api/grocery').set(asUser(user))).body.data.items as any[];

describe('GET /api/grocery', () => {
  it('creates one list per user on first use and keeps returning it', async () => {
    const first = await api.get('/api/grocery').set(asUser(USER_A));
    const second = await api.get('/api/grocery').set(asUser(USER_A));
    const other = await api.get('/api/grocery').set(asUser(USER_B));

    expect(first.status).toBe(200);
    expect(first.body.data).toEqual({ id: expect.any(String), items: [] });
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(other.body.data.id).not.toBe(first.body.data.id);
    expect(db().prepare('SELECT name FROM grocery_lists WHERE user_id = ?').get(USER_A)).toEqual({
      name: 'My shopping list',
    });
  });
});

describe('POST /api/grocery/items', () => {
  it('adds normalized items and remembers their names and units', async () => {
    const recipe = await createRecipe(api, USER_A);
    db().exec('DELETE FROM ingredient_catalog; DELETE FROM unit_catalog');

    const res = await addItems([
      { name: '  Brown   sugar ', amount: '250', unit: ' g ', recipeId: recipe.id },
      { name: 'Eggs', amount: 'a few' },
      { name: '   ' },
      'junk',
    ]);

    expect(res.status).toBe(201);
    expect(res.body.added).toBe(2);
    expect(res.body.data.items).toEqual([
      { id: expect.any(String), name: 'Brown sugar', amount: 250, unit: 'g', checked: false, recipeId: recipe.id },
      { id: expect.any(String), name: 'Eggs', amount: 0, unit: '', checked: false },
    ]);
    expect((await api.get('/api/ingredients').set(asUser(USER_A))).body.data).toEqual(['Brown sugar', 'Eggs']);
    expect((await api.get('/api/units').set(asUser(USER_A))).body.data).toEqual(['g']);
  });

  it('merges the same ingredient in the same unit, case-insensitively', async () => {
    await addItems([{ name: 'Milk', amount: 200, unit: 'ml' }]);
    const res = await addItems([
      { name: 'milk', amount: 300, unit: 'ML' },
      { name: 'Milk', amount: 1, unit: 'l' },
      { name: 'MILK ', amount: 100, unit: 'ml' },
    ]);

    expect(res.body.added).toBe(3);
    expect(res.body.data.items.map((i: any) => [i.name, i.amount, i.unit])).toEqual(
      expect.arrayContaining([
        ['Milk', 600, 'ml'],
        ['Milk', 1, 'l'],
      ])
    );
    expect(res.body.data.items).toHaveLength(2);
  });

  it('revives a checked-off item when it is added again', async () => {
    const [item] = (await addItems([{ name: 'Bread', amount: 1 }])).body.data.items;
    await api.patch(`/api/grocery/items/${item.id}`).set(asUser(USER_A)).send({ checked: true });

    const res = await addItems([{ name: 'bread', amount: 1 }]);
    expect(res.body.data.items).toEqual([expect.objectContaining({ id: item.id, amount: 2, checked: false })]);
  });

  it('caps a single request at 200 items', async () => {
    const items = Array.from({ length: 250 }, (_, i) => ({ name: `Item ${i}` }));
    expect((await addItems(items)).body.added).toBe(200);
  });

  it.each([undefined, [], [{ name: '' }], 'nope'])('rejects %j', async (items) => {
    const res = await addItems(items);
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('No valid items provided');
  });
});

describe('PATCH /api/grocery/items/:id', () => {
  it('ticks items off and sorts unchecked items first, then by name', async () => {
    const items = (await addItems([{ name: 'banana' }, { name: 'Apple' }, { name: 'cherry' }])).body.data.items;
    expect(items.map((i: any) => i.name)).toEqual(['Apple', 'banana', 'cherry']);

    const apple = items[0];
    const res = await api.patch(`/api/grocery/items/${apple.id}`).set(asUser(USER_A)).send({ checked: true });
    expect(res.status).toBe(200);
    expect(res.body.data.items.map((i: any) => [i.name, i.checked])).toEqual([
      ['banana', false],
      ['cherry', false],
      ['Apple', true],
    ]);

    await api.patch(`/api/grocery/items/${apple.id}`).set(asUser(USER_A)).send({ checked: false });
    expect((await itemsOf())[0]).toMatchObject({ name: 'Apple', checked: false });
  });

  it('updates the amount', async () => {
    const [item] = (await addItems([{ name: 'Rice', amount: 1, unit: 'kg' }])).body.data.items;
    const res = await api.patch(`/api/grocery/items/${item.id}`).set(asUser(USER_A)).send({ amount: '2.5' });
    expect(res.body.data.items[0]).toMatchObject({ amount: 2.5, checked: false });
  });

  it('requires something to update', async () => {
    const [item] = (await addItems([{ name: 'Rice' }])).body.data.items;
    const res = await api.patch(`/api/grocery/items/${item.id}`).set(asUser(USER_A)).send({ checked: 'yes' });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe('Nothing to update');
  });

  it("returns 404 for another user's item and 400 for a blank id", async () => {
    const [item] = (await addItems([{ name: 'Rice' }])).body.data.items;
    expect(
      (await api.patch(`/api/grocery/items/${item.id}`).set(asUser(USER_B)).send({ checked: true })).status
    ).toBe(404);
    expect((await api.patch('/api/grocery/items/%20').set(asUser(USER_A)).send({ checked: true })).status).toBe(400);
    expect((await itemsOf())[0].checked).toBe(false);
  });
});

describe('DELETE /api/grocery/items/:id', () => {
  it('removes an owned item', async () => {
    const [rice, salt] = (await addItems([{ name: 'Rice' }, { name: 'Salt' }])).body.data.items;

    expect((await api.delete(`/api/grocery/items/${rice.id}`).set(asUser(USER_B))).status).toBe(404);

    const res = await api.delete(`/api/grocery/items/${rice.id}`).set(asUser(USER_A));
    expect(res.status).toBe(200);
    expect(res.body.data.items).toEqual([salt]);
    expect((await api.delete(`/api/grocery/items/${rice.id}`).set(asUser(USER_A))).status).toBe(404);
    expect((await api.delete('/api/grocery/items/%20').set(asUser(USER_A))).status).toBe(400);
  });
});

describe('DELETE /api/grocery/checked', () => {
  it("clears only the user's checked items", async () => {
    const items = (await addItems([{ name: 'A' }, { name: 'B' }, { name: 'C' }])).body.data.items;
    const [bItem] = (await addItems([{ name: 'B' }], USER_B)).body.data.items;
    await api.patch(`/api/grocery/items/${bItem.id}`).set(asUser(USER_B)).send({ checked: true });
    for (const item of items.slice(0, 2)) {
      await api.patch(`/api/grocery/items/${item.id}`).set(asUser(USER_A)).send({ checked: true });
    }

    const res = await api.delete('/api/grocery/checked').set(asUser(USER_A));
    expect(res.status).toBe(200);
    expect(res.body.removed).toBe(2);
    expect(res.body.data.items.map((i: any) => i.name)).toEqual(['C']);
    expect(await itemsOf(USER_B)).toHaveLength(1);
  });
});

it('keeps items when the recipe they came from is deleted', async () => {
  const recipe = await createRecipe(api, USER_A);
  await addItems([{ name: 'Flour', recipeId: recipe.id }]);
  await api.delete(`/api/recipes/${recipe.id}`).set(asUser(USER_A));

  const [item] = await itemsOf();
  expect(item.name).toBe('Flour');
  expect(item).not.toHaveProperty('recipeId');
});
