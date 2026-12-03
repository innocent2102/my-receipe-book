// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/recipes/from-photo/route';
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

const upload = (body: Uint8Array<ArrayBuffer>, type = 'image/jpeg') =>
  new NextRequest('http://localhost/api/recipes/from-photo', {
    method: 'POST',
    body,
    headers: { 'Content-Type': type },
  });

describe('POST /api/recipes/from-photo', () => {
  it('returns 401 without a session', async () => {
    sessionMock.mockResolvedValue(null);
    expect((await POST(upload(new Uint8Array([1])))).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects unsupported, empty and oversized photos locally', async () => {
    const unsupported = await POST(upload(new Uint8Array([1]), 'image/heic'));
    expect(unsupported.status).toBe(415);
    expect(await unsupported.json()).toMatchObject({ code: 'unsupported_type' });

    const empty = await POST(upload(new Uint8Array(0)));
    expect(empty.status).toBe(400);
    expect(await empty.json()).toMatchObject({ code: 'empty' });

    const large = await POST(upload(new Uint8Array(10 * 1024 * 1024 + 1)));
    expect(large.status).toBe(413);
    expect(await large.json()).toMatchObject({ code: 'too_large' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards the photo bytes for the signed-in user and returns the draft', async () => {
    const draft = { title: 'Pancakes', ingredients: [], instructions: [] };
    backendReplies(fetchMock, { success: true, data: draft });
    const res = await POST(upload(new Uint8Array([1, 2, 3]), 'Image/PNG; charset=binary'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data: draft });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BACKEND}/api/recipes/from-photo`);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ ...proxyHeaders(), 'Content-Type': 'image/png' });
    expect(new Uint8Array(init.body as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('passes backend errors and their codes through', async () => {
    backendReplies(fetchMock, { success: false, code: 'no_recipe_found' }, 422);
    const res = await POST(upload(new Uint8Array([1])));
    expect(res.status).toBe(422);
    expect(await res.json()).toEqual({ success: false, code: 'no_recipe_found' });
  });
});
