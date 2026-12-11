// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/recipes/image-suggestions/route';
import { BACKEND, backendReplies, proxyHeaders, resetBackend, session, setupBackend } from './helpers';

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

const search = (body: string) =>
  new NextRequest('http://localhost/api/recipes/image-suggestions', { method: 'POST', body });

describe('POST /api/recipes/image-suggestions', () => {
  it('returns 401 without a session', async () => {
    sessionMock.mockResolvedValue(null);
    expect((await POST(search('{"title":"Soup"}'))).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a body that is not JSON', async () => {
    expect((await POST(search('nope'))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards the recipe for the signed-in user and passes the answer through', async () => {
    const reply = { success: true, data: { candidates: [] }, meta: { aiUsed: true } };
    backendReplies(fetchMock, reply);

    const res = await POST(search('{"title":"Soup","sourceUrl":"https://a.example/"}'));

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(reply);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BACKEND}/api/recipes/image-suggestions`);
    expect(init.headers).toEqual({ ...proxyHeaders(), 'Content-Type': 'application/json' });
    expect(JSON.parse(init.body as string)).toEqual({ title: 'Soup', sourceUrl: 'https://a.example/' });
  });

  it('passes backend errors and their codes through', async () => {
    backendReplies(fetchMock, { success: false, code: 'no_image_found' }, 422);
    const res = await POST(search('{"title":"Soup"}'));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ success: false, code: 'no_image_found' });
  });
});
