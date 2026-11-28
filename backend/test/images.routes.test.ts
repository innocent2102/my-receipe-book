import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { deleteUnusedImage, imageIdFromUrl } from '../src/routes/images.js';
import { type Api, asUser, db, insertRecipeRow, setupApi, USER_A } from './helpers.js';

let api: Api;

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

beforeAll(async () => {
  api = await setupApi();
});

beforeEach(() => {
  db().exec('DELETE FROM recipe_images; DELETE FROM recipes;');
});

const upload = (body: Buffer | string, contentType: string, user: string | null = USER_A) => {
  const req = api.post('/api/images').set('Content-Type', contentType);
  return (user ? req.set(asUser(user)) : req).send(body);
};

const imageCount = () => (db().prepare('SELECT COUNT(*) AS n FROM recipe_images').get() as { n: number }).n;

describe('POST /api/images', () => {
  it.each([
    ['image/png', 'png'],
    ['image/jpeg', 'jpg'],
    ['image/webp', 'webp'],
    ['image/gif', 'gif'],
  ])('stores a %s upload under an unguessable id', async (type, ext) => {
    const res = await upload(PNG, type);
    expect(res.status).toBe(201);
    const { id, url } = res.body.data;
    expect(id).toMatch(new RegExp(`^[A-Za-z0-9_-]{16}\\.${ext}$`));
    expect(url).toBe(`/api/images/${id}`);
    expect(db().prepare('SELECT user_id, mime_type FROM recipe_images WHERE id = ?').get(id)).toEqual({
      user_id: USER_A,
      mime_type: type,
    });
  });

  it('rejects unsupported types', async () => {
    const res = await upload('<svg/>', 'image/svg+xml');
    expect(res.status).toBe(415);
    expect(res.body.code).toBe('unsupported_type');
    expect(imageCount()).toBe(0);
  });

  it('rejects an empty upload', async () => {
    const res = await upload(Buffer.alloc(0), 'image/png');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('empty');
  });

  it('rejects images over 4 MB', async () => {
    const res = await upload(Buffer.alloc(4 * 1024 * 1024 + 1), 'image/png');
    expect(res.status).toBe(413);
    expect(imageCount()).toBe(0);
  });

  it('requires a user', async () => {
    expect((await upload(PNG, 'image/png', null)).status).toBe(401);
  });
});

describe('GET /api/images/:id', () => {
  it('serves the stored bytes publicly with long-lived caching', async () => {
    const { url } = (await upload(PNG, 'image/png')).body.data;
    const res = await api.get(url);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect(res.headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect(Buffer.compare(res.body as Buffer, PNG)).toBe(0);
  });

  it('returns 404 for unknown or blank ids', async () => {
    expect((await api.get('/api/images/nope.png')).status).toBe(404);
    expect((await api.get('/api/images/%20')).status).toBe(404);
  });
});

describe('imageIdFromUrl', () => {
  it.each([
    ['/api/images/abc_DEF-123.jpg', 'abc_DEF-123.jpg'],
    ['  /api/images/x.webp ', 'x.webp'],
    ['https://cdn.example.com/api/images/x.jpg', null],
    ['/api/images/../secret.jpg', null],
    ['/api/images/x', null],
    ['/api/images/x.JPG', null],
    ['', null],
    [null, null],
    [undefined, null],
  ])('%j -> %j', (url, id) => {
    expect(imageIdFromUrl(url)).toBe(id);
  });
});

describe('deleteUnusedImage', () => {
  it('deletes an uploaded photo no recipe points at', async () => {
    const { url } = (await upload(PNG, 'image/png')).body.data;
    deleteUnusedImage(db(), url);
    expect(imageCount()).toBe(0);
  });

  it('keeps a photo that a recipe still uses', async () => {
    const { url } = (await upload(PNG, 'image/png')).body.data;
    insertRecipeRow({ id: 'r1', userId: USER_A, imageUrl: url });
    deleteUnusedImage(db(), url);
    expect(imageCount()).toBe(1);
  });

  it('ignores external and empty addresses', async () => {
    await upload(PNG, 'image/png');
    deleteUnusedImage(db(), 'https://cdn.example.com/photo.png');
    deleteUnusedImage(db(), null);
    expect(imageCount()).toBe(1);
  });
});
