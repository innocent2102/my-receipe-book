// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getServerSession } from 'next-auth';
import { POST } from '@/app/api/feedback/route';
import { GET as getAdminMe } from '@/app/api/admin/me/route';
import { GET as getAdminFeedback } from '@/app/api/admin/feedback/route';
import { POST as postImportReport } from '@/app/api/import-reports/route';
import { GET as getAdminImportReports } from '@/app/api/admin/import-reports/route';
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

const withEmail = (id: string, email: string) => ({ ...session(id), user: { id, email } });

let fetchMock: Mock;

beforeEach(() => {
  fetchMock = setupBackend();
});

afterEach(() => {
  resetBackend();
  sessionMock.mockReset();
});

describe('/api/feedback', () => {
  it('returns 401 without a session and does not call the backend', async () => {
    sessionMock.mockResolvedValue(null);
    const res = await POST(jsonRequest('/api/feedback', 'POST', { rating: 5 }));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a body that is not JSON', async () => {
    sessionMock.mockResolvedValue(session('u1'));
    const res = await POST(request('/api/feedback', { method: 'POST', body: 'nope' }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards the feedback with the user id and e-mail and relays the answer', async () => {
    sessionMock.mockResolvedValue(withEmail('u1', 'ada@example.com'));
    backendReplies(fetchMock, { success: true, data: { id: 'f1' } }, 201);

    const res = await POST(jsonRequest('/api/feedback', 'POST', { rating: 4, comment: 'Nice' }));

    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ success: true, data: { id: 'f1' } });
    const forward = lastForward(fetchMock);
    expect(forward.url).toBe(`${BACKEND}/api/feedback`);
    expect(forward.method).toBe('POST');
    expect(forward.body).toEqual({ rating: 4, comment: 'Nice' });
    expect(forward.headers).toEqual({
      ...proxyHeaders('u1'),
      'X-User-Email': 'ada@example.com',
      'Content-Type': 'application/json',
    });
  });
});

describe('/api/import-reports', () => {
  it('returns 401 without a session', async () => {
    sessionMock.mockResolvedValue(null);
    const res = await postImportReport(jsonRequest('/api/import-reports', 'POST', { method: 'url' }));
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards the report with the user id and e-mail', async () => {
    sessionMock.mockResolvedValue(withEmail('u1', 'ada@example.com'));
    backendReplies(fetchMock, { success: true, data: { id: 'r1' } }, 201);
    const report = { method: 'url', sourceUrl: 'https://example.com/r', errorCode: 'no_recipe_found' };

    const res = await postImportReport(jsonRequest('/api/import-reports', 'POST', report));

    expect(res.status).toBe(201);
    const forward = lastForward(fetchMock);
    expect(forward.url).toBe(`${BACKEND}/api/import-reports`);
    expect(forward.body).toEqual(report);
    expect(forward.headers).toEqual({
      ...proxyHeaders('u1'),
      'X-User-Email': 'ada@example.com',
      'Content-Type': 'application/json',
    });
  });
});

describe('/api/admin', () => {
  it.each([
    ['me', getAdminMe],
    ['feedback', getAdminFeedback],
    ['import-reports', getAdminImportReports],
  ] as const)('%s returns 401 without a session', async (_name, handler) => {
    sessionMock.mockResolvedValue(null);
    const res = await handler();
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    ['me', getAdminMe, '/api/admin/me'],
    ['feedback', getAdminFeedback, '/api/admin/feedback'],
    ['import-reports', getAdminImportReports, '/api/admin/import-reports'],
  ] as const)('%s forwards the session e-mail and relays the status', async (_name, handler, path) => {
    sessionMock.mockResolvedValue(withEmail('u2', 'boss@example.com'));
    backendReplies(fetchMock, { success: false, error: 'Forbidden' }, 403);

    const res = await handler();

    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({ success: false, error: 'Forbidden' });
    const forward = lastForward(fetchMock);
    expect(forward.url).toBe(`${BACKEND}${path}`);
    expect(forward.headers).toEqual({ ...proxyHeaders('u2'), 'X-User-Email': 'boss@example.com' });
  });
});
