// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getServerSession } from 'next-auth';
import * as share from '@/app/api/share/route';
import * as shareView from '@/app/api/share/view/route';
import {
  BACKEND,
  SECRET,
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
  backendReplies(fetchMock, { success: true, data: { token: 't' } });
});

afterEach(() => {
  resetBackend();
  sessionMock.mockReset();
});

describe('/api/share', () => {
  it('returns 401 without a session', async () => {
    sessionMock.mockResolvedValue(null);
    const results = await Promise.all([
      share.GET(request('/api/share?recipeId=r')),
      share.POST(jsonRequest('/api/share', 'POST', { recipeId: 'r' })),
      share.DELETE(request('/api/share?recipeId=r', { method: 'DELETE' })),
    ]);
    expect(results.map((r) => r.status)).toEqual([401, 401, 401]);
  });

  it('GET, POST and DELETE forward to the owner endpoints', async () => {
    const res = await share.GET(request('/api/share?recipeId=r1'));
    expect(await res.json()).toEqual({ success: true, data: { token: 't' } });
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/share/recipe/r1`,
      method: 'GET',
      headers: proxyHeaders(),
    });
    await share.POST(jsonRequest('/api/share', 'POST', { recipeId: 'r1' }));
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/share`,
      method: 'POST',
      body: { recipeId: 'r1' },
    });
    await share.DELETE(request('/api/share?recipeId=r1', { method: 'DELETE' }));
    expect(lastForward(fetchMock)).toMatchObject({ url: `${BACKEND}/api/share/recipe/r1`, method: 'DELETE' });
  });

  it('validates the recipe id and body', async () => {
    const results = await Promise.all([
      share.GET(request('/api/share')),
      share.POST(request('/api/share', { method: 'POST', body: '{' })),
      share.DELETE(request('/api/share', { method: 'DELETE' })),
    ]);
    expect(results.map((r) => r.status)).toEqual([400, 400, 400]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('/api/share/view', () => {
  it('GET needs no session and sends only the proxy secret', async () => {
    sessionMock.mockResolvedValue(null);
    const res = await shareView.GET(request('/api/share/view?token=abc'));
    expect(res.status).toBe(200);
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/share/view/abc`,
      headers: { 'X-Recipes-Proxy-Secret': SECRET },
    });
    expect(sessionMock).not.toHaveBeenCalled();
  });

  it('GET passes a 404 through and requires a token', async () => {
    expect((await shareView.GET(request('/api/share/view'))).status).toBe(400);
    backendReplies(fetchMock, { success: false }, 404);
    expect((await shareView.GET(request('/api/share/view?token=gone'))).status).toBe(404);
  });

  it('POST copies the recipe for the signed-in user', async () => {
    await shareView.POST(request('/api/share/view?token=abc', { method: 'POST' }));
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/share/view/abc/import`,
      method: 'POST',
      headers: proxyHeaders(),
    });
  });

  it('POST requires a session and a token', async () => {
    expect((await shareView.POST(request('/api/share/view', { method: 'POST' }))).status).toBe(400);
    sessionMock.mockResolvedValue(null);
    expect((await shareView.POST(request('/api/share/view?token=a', { method: 'POST' }))).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
