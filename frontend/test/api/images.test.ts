// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getServerSession } from 'next-auth';
import { NextRequest } from 'next/server';
import { POST } from '@/app/api/images/route';
import { GET } from '@/app/api/images/[id]/route';
import { BACKEND, SECRET, backendReplies, proxyHeaders, resetBackend, session, setupBackend } from './helpers';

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

const upload = (body: Uint8Array<ArrayBuffer>, type = 'image/png') =>
  new NextRequest('http://localhost/api/images', {
    method: 'POST',
    body,
    headers: { 'Content-Type': type },
  });

describe('POST /api/images', () => {
  it('returns 401 without a session', async () => {
    sessionMock.mockResolvedValue(null);
    expect((await POST(upload(new Uint8Array([1])))).status).toBe(401);
  });

  it('rejects unsupported, empty and oversized uploads', async () => {
    const unsupported = await POST(upload(new Uint8Array([1]), 'text/plain'));
    expect(unsupported.status).toBe(415);
    expect(await unsupported.json()).toMatchObject({ code: 'unsupported_type' });

    const empty = await POST(upload(new Uint8Array(0)));
    expect(empty.status).toBe(400);
    expect(await empty.json()).toMatchObject({ code: 'empty' });

    const large = await POST(upload(new Uint8Array(4 * 1024 * 1024 + 1)));
    expect(large.status).toBe(413);
    expect(await large.json()).toMatchObject({ code: 'too_large' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards the raw bytes with the normalised content type', async () => {
    backendReplies(fetchMock, { success: true, data: { url: '/api/images/1' } }, 201);
    const res = await POST(upload(new Uint8Array([1, 2, 3]), 'IMAGE/JPEG; charset=binary'));
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { url: '/api/images/1' } });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BACKEND}/api/images`);
    expect(init.method).toBe('POST');
    expect(init.headers).toEqual({ ...proxyHeaders(), 'Content-Type': 'image/jpeg' });
    expect(new Uint8Array(init.body as ArrayBuffer)).toEqual(new Uint8Array([1, 2, 3]));
  });
});

describe('GET /api/images/[id]', () => {
  const get = (id: string) => GET(new NextRequest(`http://localhost/api/images/${id}`), { params: { id } });

  it('streams the image with immutable caching and no session', async () => {
    fetchMock.mockResolvedValue(
      new Response(new Uint8Array([9, 8]), { status: 200, headers: { 'Content-Type': 'image/webp' } })
    );
    const res = await get('abc');
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toBe('image/webp');
    expect(res.headers.get('cache-control')).toContain('immutable');
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(new Uint8Array([9, 8]));
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BACKEND}/api/images/abc`);
    expect(init.headers).toEqual({ 'X-Recipes-Proxy-Secret': SECRET });
    expect(sessionMock).not.toHaveBeenCalled();
  });

  it('falls back to a generic content type', async () => {
    fetchMock.mockResolvedValue(new Response(new Uint8Array([1]), { status: 200 }));
    const res = await get('abc');
    expect(res.headers.get('content-type')).toBe('application/octet-stream');
  });

  it('returns 404 for a blank id and passes backend errors through', async () => {
    expect((await get(' ')).status).toBe(404);
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(new Response('', { status: 404 }));
    const res = await get('missing');
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: 'Image not found' });
  });
});
