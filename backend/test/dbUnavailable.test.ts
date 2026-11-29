import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/database.js', () => ({
  initDatabase: async () => false,
  getDatabase: () => null,
  isDbAvailable: () => false,
}));

import { createApp } from '../src/app.js';
import { asUser } from './helpers.js';

const api = request(createApp());

describe('when the database is unavailable', () => {
  it('health reports it', async () => {
    expect((await api.get('/api/health')).body.database).toBe('unavailable');
  });

  it.each([
    ['get', '/api/recipes'],
    ['get', '/api/recipes/x'],
    ['post', '/api/recipes'],
    ['put', '/api/recipes/x'],
    ['delete', '/api/recipes/x'],
    ['post', '/api/recipes/import'],
    ['post', '/api/recipes/bulk-delete'],
    ['get', '/api/ingredients'],
    ['post', '/api/ingredients'],
    ['delete', '/api/ingredients'],
    ['get', '/api/tags'],
    ['post', '/api/tags'],
    ['delete', '/api/tags'],
    ['get', '/api/grocery'],
    ['post', '/api/grocery/items'],
    ['patch', '/api/grocery/items/x'],
    ['delete', '/api/grocery/items/x'],
    ['delete', '/api/grocery/checked'],
    ['get', '/api/planned'],
    ['post', '/api/planned'],
    ['delete', '/api/planned/x'],
    ['get', '/api/meal-plans'],
    ['post', '/api/meal-plans'],
    ['put', '/api/meal-plans/x'],
    ['delete', '/api/meal-plans/x'],
    ['get', '/api/share/view/x'],
    ['post', '/api/share/view/x/import'],
    ['get', '/api/share/recipe/x'],
    ['post', '/api/share'],
    ['delete', '/api/share/recipe/x'],
    ['get', '/api/images/x.png'],
  ] as const)('%s %s responds 503', async (method, path) => {
    const res = await api[method](path).set(asUser('alice')).send({});
    expect(res.status).toBe(503);
    expect(res.body).toEqual({ success: false, error: 'Database unavailable' });
  });

  it('image upload responds 503 after authenticating', async () => {
    const res = await api
      .post('/api/images')
      .set(asUser('alice'))
      .set('Content-Type', 'image/png')
      .send(Buffer.from([1, 2, 3]));
    expect(res.status).toBe(503);
  });
});
