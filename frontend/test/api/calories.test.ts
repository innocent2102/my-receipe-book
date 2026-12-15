// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getServerSession } from 'next-auth';
import { GET, PUT } from '@/app/api/user-settings/route';
import { POST } from '@/app/api/recipes/calorie-estimate/route';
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

describe('/api/user-settings', () => {
  it('returns 401 without a session', async () => {
    sessionMock.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
    expect((await PUT(jsonRequest('/api/user-settings', 'PUT', { calorieTracking: true }))).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads the settings of the signed-in user', async () => {
    const reply = { success: true, data: { calorieTracking: true, dailyCalorieLimit: 1800 } };
    backendReplies(fetchMock, reply);
    const res = await GET();
    expect(await res.json()).toEqual(reply);
    const forward = lastForward(fetchMock);
    expect(forward.url).toBe(`${BACKEND}/api/user-settings`);
    expect(forward.method).toBe('GET');
    expect(forward.headers).toEqual(proxyHeaders());
  });

  it('forwards changes and passes validation errors through', async () => {
    backendReplies(fetchMock, { success: false, error: 'Bad limit' }, 400);
    const res = await PUT(jsonRequest('/api/user-settings', 'PUT', { dailyCalorieLimit: 5 }));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ success: false, error: 'Bad limit' });
    const forward = lastForward(fetchMock);
    expect(forward.method).toBe('PUT');
    expect(forward.headers).toEqual({ ...proxyHeaders(), 'Content-Type': 'application/json' });
    expect(forward.body).toEqual({ dailyCalorieLimit: 5 });
  });

  it('rejects a body that is not JSON', async () => {
    expect((await PUT(request('/api/user-settings', { method: 'PUT', body: 'nope' }))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('POST /api/recipes/calorie-estimate', () => {
  it('returns 401 without a session', async () => {
    sessionMock.mockResolvedValue(null);
    expect((await POST(jsonRequest('/api/recipes/calorie-estimate', 'POST', { recipeId: 'r1' }))).status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a body that is not JSON', async () => {
    const res = await POST(request('/api/recipes/calorie-estimate', { method: 'POST', body: 'nope' }));
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('forwards the request for the signed-in user and passes error codes through', async () => {
    backendReplies(fetchMock, { success: false, code: 'rate_limited' }, 429);
    const res = await POST(jsonRequest('/api/recipes/calorie-estimate', 'POST', { recipeId: 'r1' }));
    expect(res.status).toBe(429);
    expect(await res.json()).toEqual({ success: false, code: 'rate_limited' });
    const forward = lastForward(fetchMock);
    expect(forward.url).toBe(`${BACKEND}/api/recipes/calorie-estimate`);
    expect(forward.headers).toEqual({ ...proxyHeaders(), 'Content-Type': 'application/json' });
    expect(forward.body).toEqual({ recipeId: 'r1' });
  });
});
