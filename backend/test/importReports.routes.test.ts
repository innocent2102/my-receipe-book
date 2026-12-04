import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Api, asUser, db, setupApi } from './helpers.js';

let api: Api;

const ADMIN = { 'x-user-id': 'admin-1', 'x-user-email': 'boss@example.com' };

const draft = {
  title: 'Imported soup',
  ingredients: [{ name: 'Water', amount: 1, unit: 'l' }],
  instructions: ['Boil'],
  sourceUrl: 'https://example.com/soup',
};

beforeAll(async () => {
  api = await setupApi();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('POST /api/import-reports', () => {
  it('stores the imported draft, context and comment with the sender', async () => {
    const res = await api
      .post('/api/import-reports')
      .set({ ...asUser('ir-1'), 'x-user-email': 'Ada@Example.com' })
      .send({
        method: 'url',
        sourceUrl: 'https://example.com/soup',
        aiUsed: true,
        comment: '  Steps are missing  ',
        draft,
      });

    expect(res.status).toBe(201);
    const row = db().prepare('SELECT * FROM import_reports WHERE id = ?').get(res.body.data.id) as Record<string, unknown>;
    expect(row).toMatchObject({
      user_id: 'ir-1',
      user_email: 'ada@example.com',
      method: 'url',
      source_url: 'https://example.com/soup',
      ai_used: 1,
      error_code: null,
      comment: 'Steps are missing',
    });
    expect(JSON.parse(row.draft as string)).toEqual(draft);
  });

  it('accepts a failed import reported with its error code and no draft', async () => {
    const res = await api
      .post('/api/import-reports')
      .set(asUser('ir-2'))
      .send({ method: 'url', sourceUrl: 'https://example.com/x', errorCode: 'no_recipe_found' });

    expect(res.status).toBe(201);
    const row = db().prepare('SELECT draft, error_code, ai_used FROM import_reports WHERE id = ?').get(res.body.data.id);
    expect(row).toEqual({ draft: null, error_code: 'no_recipe_found', ai_used: 0 });
  });

  it.each([
    ['an unknown method', { method: 'fax', draft }],
    ['nothing to report', { method: 'url', sourceUrl: 'https://example.com' }],
    ['a draft without a title', { method: 'photo', draft: { ingredients: [] } }],
    ['a draft that is not an object', { method: 'photo', draft: ['x'] }],
    ['a malformed error code', { method: 'url', errorCode: 'DROP TABLE' }],
    ['a comment that is not text', { method: 'url', draft, comment: 5 }],
    ['a too long comment', { method: 'url', draft, comment: 'x'.repeat(2001) }],
    ['a too large draft', { method: 'url', draft: { title: 'x', description: 'y'.repeat(200_000) } }],
  ])('rejects %s', async (_name, body) => {
    const res = await api.post('/api/import-reports').set(asUser('ir-3')).send(body);
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('requires a user', async () => {
    const res = await api.post('/api/import-reports').send({ method: 'url', draft });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/admin/import-reports', () => {
  it('is forbidden for users that are not admins', async () => {
    vi.stubEnv('ADMIN_EMAILS', 'boss@example.com');
    const res = await api
      .get('/api/admin/import-reports')
      .set({ ...asUser('u-1'), 'x-user-email': 'ada@example.com' });
    expect(res.status).toBe(403);
  });

  it('lists every user\'s reports newest first with the parsed draft', async () => {
    vi.stubEnv('ADMIN_EMAILS', 'boss@example.com');
    db().prepare('DELETE FROM import_reports').run();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T10:00:00Z'));
    await api.post('/api/import-reports').set(asUser('a')).send({ method: 'photo', aiUsed: true, draft });
    vi.setSystemTime(new Date('2026-01-02T10:00:00Z'));
    await api
      .post('/api/import-reports')
      .set(asUser('b'))
      .send({ method: 'url', sourceUrl: 'https://example.com/x', errorCode: 'access_denied', comment: 'Blocked' });

    const res = await api.get('/api/admin/import-reports').set(ADMIN);

    expect(res.status).toBe(200);
    expect(res.body.data.count).toBe(2);
    expect(res.body.data.items).toEqual([
      {
        id: expect.any(String),
        userId: 'b',
        userEmail: null,
        method: 'url',
        sourceUrl: 'https://example.com/x',
        aiUsed: false,
        errorCode: 'access_denied',
        comment: 'Blocked',
        draft: null,
        createdAt: '2026-01-02T10:00:00.000Z',
      },
      expect.objectContaining({ userId: 'a', method: 'photo', aiUsed: true, draft }),
    ]);
  });
});
