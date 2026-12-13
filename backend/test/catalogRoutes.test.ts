import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Api, asUser, db, setupApi, USER_A, USER_B } from './helpers.js';

let api: Api;

beforeAll(async () => {
  api = await setupApi();
});

beforeEach(() => {
  db().exec('DELETE FROM ingredient_catalog; DELETE FROM tag_catalog; DELETE FROM unit_catalog;');
});

describe.each([
  { path: '/api/ingredients', required: 'Ingredient name is required', notFound: 'Ingredient not found' },
  { path: '/api/tags', required: 'Tag is required', notFound: 'Tag not found' },
  { path: '/api/units', required: 'Unit is required', notFound: 'Unit not found' },
])('$path', ({ path, required, notFound }) => {
  const add = (name: unknown, user = USER_A) => api.post(path).set(asUser(user)).send({ name });

  it('adds names and returns the sorted catalog', async () => {
    await add('Paprika');
    const res = await add('  basil ');
    expect(res.status).toBe(201);
    expect(res.body).toEqual({ success: true, data: ['basil', 'Paprika'] });
  });

  it('does not duplicate a name with different casing', async () => {
    await add('Basil');
    expect((await add('BASIL')).body.data).toEqual(['Basil']);
  });

  it.each([undefined, '   ', 42])('rejects the name %j', async (name) => {
    const res = await add(name);
    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, error: required });
  });

  it('filters by the q parameter and keeps catalogs per user', async () => {
    await add('Basil');
    await add('Black pepper');
    await add('Salt');
    await add('Bay leaf', USER_B);

    expect((await api.get(path).query({ q: 'b' }).set(asUser(USER_A))).body.data).toEqual([
      'Basil',
      'Black pepper',
    ]);
    expect((await api.get(path).set(asUser(USER_B))).body.data).toEqual(['Bay leaf']);
  });

  it('removes a name by query parameter', async () => {
    await add('Basil');
    await add('Salt');

    const res = await api.delete(path).query({ name: 'basil' }).set(asUser(USER_A));
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual(['Salt']);

    const again = await api.delete(path).query({ name: 'basil' }).set(asUser(USER_A));
    expect(again.status).toBe(404);
    expect(again.body.error).toBe(notFound);
  });

  it("cannot remove another user's name", async () => {
    await add('Basil');
    expect((await api.delete(path).query({ name: 'Basil' }).set(asUser(USER_B))).status).toBe(404);
  });

  it('requires a name to remove', async () => {
    const res = await api.delete(path).set(asUser(USER_A));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(required);
  });
});
