import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { type Api, asUser, setupApi } from './helpers.js';

let api: Api;

beforeAll(async () => {
  api = await setupApi();
});

afterEach(() => {
  delete process.env.RECIPES_PROXY_SECRET;
});

/** Every endpoint that acts on behalf of a user. */
const PROTECTED: [method: 'get' | 'post' | 'put' | 'patch' | 'delete', path: string][] = [
  ['get', '/api/recipes'],
  ['get', '/api/recipes/some-id'],
  ['post', '/api/recipes'],
  ['put', '/api/recipes/some-id'],
  ['delete', '/api/recipes/some-id'],
  ['post', '/api/recipes/import'],
  ['post', '/api/recipes/from-url'],
  ['post', '/api/recipes/bulk-delete'],
  ['get', '/api/ingredients'],
  ['post', '/api/ingredients'],
  ['delete', '/api/ingredients'],
  ['get', '/api/tags'],
  ['post', '/api/tags'],
  ['delete', '/api/tags'],
  ['get', '/api/grocery'],
  ['post', '/api/grocery/items'],
  ['patch', '/api/grocery/items/some-id'],
  ['delete', '/api/grocery/items/some-id'],
  ['delete', '/api/grocery/checked'],
  ['get', '/api/planned'],
  ['post', '/api/planned'],
  ['delete', '/api/planned/some-id'],
  ['get', '/api/meal-plans'],
  ['post', '/api/meal-plans'],
  ['put', '/api/meal-plans/some-id'],
  ['delete', '/api/meal-plans/some-id'],
  ['post', '/api/share'],
  ['get', '/api/share/recipe/some-id'],
  ['delete', '/api/share/recipe/some-id'],
  ['post', '/api/share/view/some-token/import'],
  ['post', '/api/images'],
];

describe('GET /api/health', () => {
  it('reports the backend and database status', async () => {
    const res = await api.get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok', message: 'Backend is running', database: 'available' });
  });

  it('allows cross-origin requests', async () => {
    const res = await api.get('/api/health').set('Origin', 'https://app.example.com');
    expect(res.headers['access-control-allow-origin']).toBe('*');
  });
});

describe('authentication', () => {
  it.each(PROTECTED)('%s %s requires x-user-id', async (method, path) => {
    const res = await api[method](path).send({});
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ success: false, error: 'Missing user' });
  });

  it('rejects a blank user id', async () => {
    expect((await api.get('/api/recipes').set('x-user-id', '   ')).status).toBe(401);
  });

  describe('with RECIPES_PROXY_SECRET', () => {
    it.each(PROTECTED)('%s %s requires the proxy secret', async (method, path) => {
      process.env.RECIPES_PROXY_SECRET = 'top-secret';
      const res = await api[method](path).set(asUser('alice')).send({});
      expect(res.status).toBe(401);
      expect(res.body).toEqual({ success: false, error: 'Unauthorized' });
    });

    it('rejects a wrong secret and accepts the right one', async () => {
      process.env.RECIPES_PROXY_SECRET = 'top-secret';
      const wrong = await api.get('/api/recipes').set(asUser('alice')).set('x-recipes-proxy-secret', 'guess');
      expect(wrong.status).toBe(401);

      const right = await api.get('/api/recipes').set(asUser('alice')).set('x-recipes-proxy-secret', 'top-secret');
      expect(right.status).toBe(200);
    });

    it('keeps share views and images public', async () => {
      process.env.RECIPES_PROXY_SECRET = 'top-secret';
      expect((await api.get('/api/share/view/unknown')).status).toBe(404);
      expect((await api.get('/api/images/unknown.png')).status).toBe(404);
    });
  });
});

it('answers malformed JSON with a JSON 400', async () => {
  const res = await api
    .post('/api/recipes')
    .set(asUser('alice'))
    .set('content-type', 'application/json')
    .send('{not json');
  expect(res.status).toBe(400);
  expect(res.body).toEqual({ success: false, error: 'Invalid request body' });
});

it('accepts JSON bodies larger than the 100kb default', async () => {
  const recipes = Array.from({ length: 300 }, (_, i) => ({ title: `Recipe ${i}`, description: 'x'.repeat(1000) }));
  const res = await api.post('/api/recipes/import').set(asUser('bulk')).send({ recipes });
  expect(res.status).toBe(201);
  expect(res.body.data.imported).toBe(300);
});
