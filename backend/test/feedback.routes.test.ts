import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type Api, asUser, db, setupApi } from './helpers.js';

let api: Api;

const ADMIN = { 'x-user-id': 'admin-1', 'x-user-email': 'Boss@Example.com' };

function asUserWithEmail(id: string, email: string) {
  return { ...asUser(id), 'x-user-email': email };
}

beforeAll(async () => {
  api = await setupApi();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('POST /api/feedback', () => {
  it('stores the rating, trimmed comment and context with the sender', async () => {
    const res = await api
      .post('/api/feedback')
      .set(asUserWithEmail('fb-1', 'Ada@Example.com'))
      .send({ rating: 4, comment: '  Search is slow  ', page: '/recipes', userAgent: 'Firefox' });

    expect(res.status).toBe(201);
    expect(res.body.success).toBe(true);
    const row = db().prepare('SELECT * FROM feedback WHERE id = ?').get(res.body.data.id);
    expect(row).toMatchObject({
      user_id: 'fb-1',
      user_email: 'ada@example.com',
      rating: 4,
      comment: 'Search is slow',
      page: '/recipes',
      user_agent: 'Firefox',
    });
  });

  it('accepts a rating without a comment', async () => {
    const res = await api.post('/api/feedback').set(asUser('fb-2')).send({ rating: 5, comment: '   ' });

    expect(res.status).toBe(201);
    const row = db().prepare('SELECT comment, user_email FROM feedback WHERE id = ?').get(res.body.data.id);
    expect(row).toEqual({ comment: null, user_email: null });
  });

  it.each([
    [{}],
    [{ rating: 0 }],
    [{ rating: 6 }],
    [{ rating: 3.5 }],
    [{ rating: '5' }],
    [{ rating: 3, comment: 42 }],
    [{ rating: 3, comment: 'x'.repeat(2001) }],
  ])('rejects invalid feedback %j', async (body) => {
    const res = await api.post('/api/feedback').set(asUser('fb-3')).send(body);
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
  });

  it('requires a user', async () => {
    const res = await api.post('/api/feedback').send({ rating: 5 });
    expect(res.status).toBe(401);
  });
});

describe('GET /api/admin/me', () => {
  it('reports admins case-insensitively from ADMIN_EMAILS', async () => {
    vi.stubEnv('ADMIN_EMAILS', 'someone@example.com, boss@example.com');

    const admin = await api.get('/api/admin/me').set(ADMIN);
    const user = await api.get('/api/admin/me').set(asUserWithEmail('u-1', 'ada@example.com'));
    const noEmail = await api.get('/api/admin/me').set(asUser('u-2'));

    expect(admin.body).toEqual({ success: true, data: { isAdmin: true } });
    expect(user.body.data.isAdmin).toBe(false);
    expect(noEmail.body.data.isAdmin).toBe(false);
  });

  it('has no admins when ADMIN_EMAILS is not set', async () => {
    vi.stubEnv('ADMIN_EMAILS', '');
    const res = await api.get('/api/admin/me').set(ADMIN);
    expect(res.body.data.isAdmin).toBe(false);
  });

  it('requires a user', async () => {
    const res = await api.get('/api/admin/me');
    expect(res.status).toBe(401);
  });
});

describe('GET /api/admin/feedback', () => {
  it('is forbidden for users that are not admins', async () => {
    vi.stubEnv('ADMIN_EMAILS', 'boss@example.com');

    const res = await api.get('/api/admin/feedback').set(asUserWithEmail('u-3', 'ada@example.com'));

    expect(res.status).toBe(403);
    expect(res.body).toEqual({ success: false, error: 'Forbidden' });
  });

  it('requires a user', async () => {
    const res = await api.get('/api/admin/feedback');
    expect(res.status).toBe(401);
  });

  it('lists every user\'s feedback newest first with a rating summary', async () => {
    vi.stubEnv('ADMIN_EMAILS', 'boss@example.com');
    db().prepare('DELETE FROM feedback').run();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-01-01T10:00:00Z'));
    await api.post('/api/feedback').set(asUserWithEmail('a', 'a@example.com')).send({ rating: 2, comment: 'Crashes' });
    vi.setSystemTime(new Date('2026-01-02T10:00:00Z'));
    await api.post('/api/feedback').set(asUserWithEmail('b', 'b@example.com')).send({ rating: 5 });
    vi.setSystemTime(new Date('2026-01-03T10:00:00Z'));
    await api.post('/api/feedback').set(asUser('c')).send({ rating: 5, page: '/planner' });

    const res = await api.get('/api/admin/feedback').set(ADMIN);

    expect(res.status).toBe(200);
    expect(res.body.data.items.map((item: { userId: string }) => item.userId)).toEqual(['c', 'b', 'a']);
    expect(res.body.data.items[2]).toMatchObject({
      userEmail: 'a@example.com',
      rating: 2,
      comment: 'Crashes',
      createdAt: '2026-01-01T10:00:00.000Z',
    });
    expect(res.body.data.summary).toEqual({
      count: 3,
      averageRating: 4,
      ratingCounts: { 1: 0, 2: 1, 3: 0, 4: 0, 5: 2 },
    });
  });

  it('reports an empty summary without feedback', async () => {
    vi.stubEnv('ADMIN_EMAILS', 'boss@example.com');
    db().prepare('DELETE FROM feedback').run();

    const res = await api.get('/api/admin/feedback').set(ADMIN);

    expect(res.body.data).toEqual({
      items: [],
      summary: { count: 0, averageRating: null, ratingCounts: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 } },
    });
  });
});
