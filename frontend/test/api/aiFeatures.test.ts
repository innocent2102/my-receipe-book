// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getServerSession } from 'next-auth';
import { GET } from '@/app/api/ai-features/route';
import { BACKEND, backendReplies, lastForward, proxyHeaders, resetBackend, session, setupBackend } from './helpers';

vi.mock('next-auth', () => ({ getServerSession: vi.fn() }));
const sessionMock = vi.mocked(getServerSession);

let fetchMock: Mock;

beforeEach(() => {
  fetchMock = setupBackend();
});

afterEach(() => {
  resetBackend();
  sessionMock.mockReset();
});

describe('/api/ai-features', () => {
  it('returns 401 without a session and does not call the backend', async () => {
    sessionMock.mockResolvedValue(null);
    const res = await GET();
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards the request for the signed-in user and relays the answer', async () => {
    sessionMock.mockResolvedValue(session('u7'));
    const data = { url_import_fallback: true, url_import_retry: false };
    backendReplies(fetchMock, { success: true, data });

    const res = await GET();

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true, data });
    const forward = lastForward(fetchMock);
    expect(forward.url).toBe(`${BACKEND}/api/ai-features`);
    expect(forward.headers).toEqual(proxyHeaders('u7'));
  });
});
