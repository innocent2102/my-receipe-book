import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { type Api, asUser, db, setupApi, USER_A, USER_B } from './helpers.js';
import { DEFAULT_CATALOG_ENTRIES } from '../src/catalogDefaults.js';

let api: Api;

beforeAll(async () => {
  api = await setupApi();
});

beforeEach(() => {
  db().exec('DELETE FROM ingredient_catalog; DELETE FROM tag_catalog; DELETE FROM unit_catalog; DELETE FROM catalog_dismissed;');
});

describe.each([
  { path: '/api/ingredients', kind: 'ingredients', required: 'Ingredient name is required', notFound: 'Ingredient not found' },
  { path: '/api/tags', kind: 'tags', required: 'Tag is required', notFound: 'Tag not found' },
  { path: '/api/units', kind: 'units', required: 'Unit is required', notFound: 'Unit not found' },
] as const)('$path', ({ path, kind, required, notFound }) => {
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
    await add('Grandma spice');
    expect((await api.delete(path).query({ name: 'Grandma spice' }).set(asUser(USER_B))).status).toBe(404);
  });

  it('requires a name to remove', async () => {
    const res = await api.delete(path).set(asUser(USER_A));
    expect(res.status).toBe(400);
    expect(res.body.error).toBe(required);
  });

  describe('starter suggestions', () => {
    const starters = DEFAULT_CATALOG_ENTRIES[kind];
    const list = (locale?: string, user = USER_A, q?: string) =>
      api
        .get(path)
        .query({ ...(locale ? { locale } : {}), ...(q ? { q } : {}) })
        .set(asUser(user));
    const keys = (names: string[]) => names.map((name) => name.toLowerCase());
    const onlyIn = (from: string[], other: string[]) =>
      from.find((name) => !keys(other).includes(name.toLowerCase())) as string;

    it('merges in the starters of the requested language, keeping own entries and spelling', async () => {
      const own = starters.pl[0].toUpperCase();
      await add(own);
      await add('My own entry');

      const res = await list('pl');
      expect(res.status).toBe(200);
      expect(res.body.data).toEqual(expect.arrayContaining([own, 'My own entry', ...starters.pl.slice(1)]));
      expect(res.body.data).toHaveLength(starters.pl.length + 1);
      expect([...(await list('en', USER_B)).body.data].sort()).toEqual([...starters.en].sort());
    });

    it('follows the language the list is requested in', async () => {
      const polishOnly = onlyIn(starters.pl, starters.en);
      const englishOnly = onlyIn(starters.en, starters.pl);

      const polish = (await list('pl')).body.data;
      expect(polish).toContain(polishOnly);
      expect(polish).not.toContain(englishOnly);
      const english = (await list('en')).body.data;
      expect(english).toContain(englishOnly);
      expect(english).not.toContain(polishOnly);
    });

    it('filters starters by q too', async () => {
      const [first] = starters.pl;
      const data = (await list('pl', USER_A, first)).body.data as string[];
      expect(data).toContain(first);
      expect(data.every((name) => name.toLowerCase().includes(first.toLowerCase()))).toBe(true);
    });

    it('hides a removed starter in every language until it is added again', async () => {
      const shared = starters.en.find((name) => keys(starters.pl).includes(name.toLowerCase()));
      const removed = shared ?? starters.en[0];

      const res = await api.delete(path).query({ name: removed, locale: 'en' }).set(asUser(USER_A));
      expect(res.status).toBe(200);
      expect(res.body.data).not.toContain(removed);
      expect((await list('en')).body.data).not.toContain(removed);
      expect((await list('pl')).body.data).not.toContain(removed);
      expect((await list('en', USER_B)).body.data).toContain(removed);
      expect((await api.delete(path).query({ name: removed }).set(asUser(USER_A))).status).toBe(404);

      const back = await api.post(path).query({ locale: 'en' }).set(asUser(USER_A)).send({ name: removed });
      expect(back.body.data).toContain(removed);
    });

    it.each([undefined, 'de'])('lists only own entries for the locale %j', async (locale) => {
      await add('Mine');
      expect((await list(locale)).body.data).toEqual(['Mine']);
    });
  });
});