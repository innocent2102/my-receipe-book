// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getServerSession } from 'next-auth';
import * as recipes from '@/app/api/recipes/route';
import * as fromUrl from '@/app/api/recipes/from-url/route';
import * as bulkImport from '@/app/api/recipes/import/route';
import * as bulkDelete from '@/app/api/recipes/bulk-delete/route';
import {
  BACKEND,
  backendReplies,
  jsonRequest,
  lastForward,
  proxyHeaders,
  request,
  resetBackend,
  session,
  setupBackend,
} from './helpers';

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }));
const sessionMock = vi.mocked(getServerSession);

let fetchMock: Mock;

beforeEach(() => {
  fetchMock = setupBackend();
  sessionMock.mockResolvedValue(session());
});

afterEach(() => {
  resetBackend();
  sessionMock.mockReset();
});

describe('unauthenticated access', () => {
  it.each([
    ['GET', () => recipes.GET(request('/api/recipes'))],
    ['POST', () => recipes.POST(jsonRequest('/api/recipes', 'POST', {}))],
    ['PUT', () => recipes.PUT(jsonRequest('/api/recipes?id=1', 'PUT', {}))],
    ['DELETE', () => recipes.DELETE(request('/api/recipes?id=1', { method: 'DELETE' }))],
    ['from-url', () => fromUrl.POST(jsonRequest('/api/recipes/from-url', 'POST', {}))],
    ['import', () => bulkImport.POST(jsonRequest('/api/recipes/import', 'POST', {}))],
    ['bulk-delete', () => bulkDelete.POST(jsonRequest('/api/recipes/bulk-delete', 'POST', {}))],
  ])('%s returns 401 without a session user id', async (_name, call) => {
    sessionMock.mockResolvedValue({ user: {} });
    const res = await call();
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ success: false, error: 'Unauthorized' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('/api/recipes', () => {
  it('GET lists recipes with the proxy headers', async () => {
    backendReplies(fetchMock, { success: true, data: [{ id: 'r1' }] });
    const res = await recipes.GET(request('/api/recipes'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: [{ id: 'r1' }] });
    const call = lastForward(fetchMock);
    expect(call.url).toBe(`${BACKEND}/api/recipes`);
    expect(call.headers).toEqual(proxyHeaders());
    expect(call.init.cache).toBe('no-store');
  });

  it('GET with ?id fetches one recipe and passes the status through', async () => {
    backendReplies(fetchMock, { success: false, error: 'Not found' }, 404);
    const res = await recipes.GET(request('/api/recipes?id=a%2Fb'));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: 'Not found' });
    expect(lastForward(fetchMock).url).toBe(`${BACKEND}/api/recipes/a%2Fb`);
  });

  it('returns an empty body when the backend answer is not JSON', async () => {
    fetchMock.mockResolvedValue(new Response('<html>', { status: 502 }));
    const res = await recipes.GET(request('/api/recipes'));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({});
  });

  it('POST forwards the JSON body', async () => {
    backendReplies(fetchMock, { success: true, data: { id: 'new' } }, 201);
    const res = await recipes.POST(jsonRequest('/api/recipes', 'POST', { title: 'Soup' }));
    expect(res.status).toBe(201);
    const call = lastForward(fetchMock);
    expect(call).toMatchObject({
      url: `${BACKEND}/api/recipes`,
      method: 'POST',
      body: { title: 'Soup' },
      headers: { ...proxyHeaders(), 'Content-Type': 'application/json' },
    });
  });

  it('POST rejects an invalid JSON body', async () => {
    const res = await recipes.POST(request('/api/recipes', { method: 'POST', body: '{nope' }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('PUT forwards to the recipe url', async () => {
    backendReplies(fetchMock, { success: true });
    const res = await recipes.PUT(jsonRequest('/api/recipes?id=r1', 'PUT', { title: 'New' }));
    expect(res.status).toBe(200);
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/recipes/r1`,
      method: 'PUT',
      body: { title: 'New' },
    });
  });

  it('PUT validates the id and body', async () => {
    expect((await recipes.PUT(jsonRequest('/api/recipes?id=%20', 'PUT', {}))).status).toBe(400);
    expect(
      (await recipes.PUT(request('/api/recipes?id=r1', { method: 'PUT', body: 'x' }))).status
    ).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('DELETE forwards and requires an id', async () => {
    expect((await recipes.DELETE(request('/api/recipes', { method: 'DELETE' }))).status).toBe(400);
    backendReplies(fetchMock, { success: true });
    const res = await recipes.DELETE(request('/api/recipes?id=r1', { method: 'DELETE' }));
    expect(res.status).toBe(200);
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/recipes/r1`,
      method: 'DELETE',
      headers: proxyHeaders(),
    });
  });
});

describe('/api/recipes/from-url', () => {
  it('forwards the url and passes error codes through', async () => {
    backendReplies(fetchMock, { success: false, code: 'no_recipe' }, 422);
    const res = await fromUrl.POST(
      jsonRequest('/api/recipes/from-url', 'POST', { url: 'https://example.com' })
    );
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ success: false, code: 'no_recipe' });
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/recipes/from-url`,
      method: 'POST',
      body: { url: 'https://example.com' },
    });
  });

  it('rejects an invalid body', async () => {
    const res = await fromUrl.POST(request('/api/recipes/from-url', { method: 'POST', body: '{' }));
    expect(res.status).toBe(400);
  });
});

describe('/api/recipes/import', () => {
  it('forwards the export file', async () => {
    backendReplies(fetchMock, { success: true, data: { imported: 2 } });
    const file = { format: 'x', recipes: [] };
    const res = await bulkImport.POST(jsonRequest('/api/recipes/import', 'POST', file));
    expect(await res.json()).toEqual({ success: true, data: { imported: 2 } });
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/recipes/import`,
      body: file,
    });
  });

  it('reports a non-JSON file', async () => {
    const res = await bulkImport.POST(
      request('/api/recipes/import', { method: 'POST', body: 'not json' })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ success: false, error: 'That file is not valid JSON.' });
  });
});

describe('/api/recipes/bulk-delete', () => {
  it('forwards the selected ids and relays the backend status', async () => {
    backendReplies(fetchMock, { success: true, data: { deleted: ['a'], notFound: ['b'] } });
    const res = await bulkDelete.POST(jsonRequest('/api/recipes/bulk-delete', 'POST', { ids: ['a', 'b'] }));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: { deleted: ['a'], notFound: ['b'] } });
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/recipes/bulk-delete`,
      method: 'POST',
      headers: { ...proxyHeaders(), 'Content-Type': 'application/json' },
      body: { ids: ['a', 'b'] },
    });

    backendReplies(fetchMock, { success: false, error: 'No recipes selected' }, 400);
    const rejected = await bulkDelete.POST(jsonRequest('/api/recipes/bulk-delete', 'POST', { ids: [] }));
    expect(rejected.status).toBe(400);
  });

  it('rejects a body that is not JSON', async () => {
    const res = await bulkDelete.POST(
      request('/api/recipes/bulk-delete', { method: 'POST', body: 'nope' })
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ success: false, error: 'Invalid request body' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
