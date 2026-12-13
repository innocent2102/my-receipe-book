// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getServerSession } from 'next-auth';
import * as ingredients from '@/app/api/ingredients/route';
import * as tags from '@/app/api/tags/route';
import * as units from '@/app/api/units/route';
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
  sessionMock.mockResolvedValue(session('u9'));
  backendReplies(fetchMock, { success: true, data: ['a'] });
});

afterEach(() => {
  resetBackend();
  sessionMock.mockReset();
});

describe.each([
  ['ingredients', ingredients],
  ['tags', tags],
  ['units', units],
])('/api/%s catalog', (name, route) => {
  const path = `/api/${name}`;

  it('returns 401 without a session', async () => {
    sessionMock.mockResolvedValue(null);
    const results = await Promise.all([
      route.GET(request(path)),
      route.POST(jsonRequest(path, 'POST', { name: 'x' })),
      route.DELETE(request(`${path}?name=x`, { method: 'DELETE' })),
    ]);
    expect(results.map((r) => r.status)).toEqual([401, 401, 401]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('GET lists, optionally filtered by q and passing the locale on', async () => {
    const res = await route.GET(request(path));
    expect(await res.json()).toEqual({ success: true, data: ['a'] });
    expect(lastForward(fetchMock)).toMatchObject({ url: `${BACKEND}${path}`, headers: proxyHeaders('u9') });
    await route.GET(request(`${path}?q=${encodeURIComponent(' sal t ')}`));
    expect(lastForward(fetchMock).url).toBe(`${BACKEND}${path}?q=sal+t`);
    await route.GET(request(`${path}?locale=en&q=b`));
    expect(lastForward(fetchMock).url).toBe(`${BACKEND}${path}?q=b&locale=en`);
  });

  it('POST forwards the name and tolerates an invalid body', async () => {
    await route.POST(jsonRequest(path, 'POST', { name: 'Salt' }));
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}${path}`,
      method: 'POST',
      body: { name: 'Salt' },
      headers: { ...proxyHeaders('u9'), 'Content-Type': 'application/json' },
    });
    await route.POST(request(path, { method: 'POST', body: '{' }));
    expect(lastForward(fetchMock).body).toEqual({});
    await route.POST(jsonRequest(`${path}?locale=pl`, 'POST', { name: 'Sól' }));
    expect(lastForward(fetchMock).url).toBe(`${BACKEND}${path}?locale=pl`);
  });

  it('DELETE forwards the encoded name and requires it', async () => {
    expect((await route.DELETE(request(path, { method: 'DELETE' }))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
    backendReplies(fetchMock, { success: false }, 500);
    const res = await route.DELETE(request(`${path}?name=${encodeURIComponent('A&B')}`, { method: 'DELETE' }));
    expect(res.status).toBe(500);
    expect(lastForward(fetchMock)).toMatchObject({ url: `${BACKEND}${path}?name=A%26B`, method: 'DELETE' });
    await route.DELETE(request(`${path}?locale=en&name=g`, { method: 'DELETE' }));
    expect(lastForward(fetchMock).url).toBe(`${BACKEND}${path}?name=g&locale=en`);
  });
});
