// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { getServerSession } from 'next-auth';
import * as grocery from '@/app/api/grocery/route';
import * as mealPlans from '@/app/api/meal-plans/route';
import * as planned from '@/app/api/planned/route';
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
  backendReplies(fetchMock, { success: true });
});

afterEach(() => {
  resetBackend();
  sessionMock.mockReset();
});

describe('unauthenticated access', () => {
  it.each([
    ['grocery GET', () => grocery.GET()],
    ['grocery POST', () => grocery.POST(jsonRequest('/api/grocery', 'POST', {}))],
    ['grocery PATCH', () => grocery.PATCH(jsonRequest('/api/grocery?id=1', 'PATCH', {}))],
    ['grocery DELETE', () => grocery.DELETE(request('/api/grocery?id=1', { method: 'DELETE' }))],
    ['meal-plans GET', () => mealPlans.GET(request('/api/meal-plans'))],
    ['meal-plans POST', () => mealPlans.POST(jsonRequest('/api/meal-plans', 'POST', {}))],
    ['meal-plans PUT', () => mealPlans.PUT(jsonRequest('/api/meal-plans?id=1', 'PUT', {}))],
    ['meal-plans DELETE', () => mealPlans.DELETE(request('/api/meal-plans?id=1', { method: 'DELETE' }))],
    ['planned GET', () => planned.GET()],
    ['planned POST', () => planned.POST(jsonRequest('/api/planned', 'POST', {}))],
    ['planned DELETE', () => planned.DELETE(request('/api/planned?id=1', { method: 'DELETE' }))],
  ])('%s returns 401', async (_name, call) => {
    sessionMock.mockResolvedValue(null);
    const res = await call();
    expect(res.status).toBe(401);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('/api/grocery', () => {
  it('GET forwards with no body or content type', async () => {
    backendReplies(fetchMock, { success: true, data: { items: [] } });
    const res = await grocery.GET();
    expect(await res.json()).toEqual({ success: true, data: { items: [] } });
    const call = lastForward(fetchMock);
    expect(call).toMatchObject({ url: `${BACKEND}/api/grocery`, method: 'GET' });
    expect(call.headers).toEqual(proxyHeaders());
    expect(call.init.body).toBeUndefined();
  });

  it('POST adds items', async () => {
    const body = { items: [{ name: 'Milk', amount: 1, unit: 'l' }] };
    await grocery.POST(jsonRequest('/api/grocery', 'POST', body));
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/grocery/items`,
      method: 'POST',
      body,
      headers: { ...proxyHeaders(), 'Content-Type': 'application/json' },
    });
  });

  it('PATCH toggles one item', async () => {
    await grocery.PATCH(jsonRequest('/api/grocery?id=a b', 'PATCH', { checked: true }));
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/grocery/items/a%20b`,
      method: 'PATCH',
      body: { checked: true },
    });
  });

  it('DELETE removes one item or clears checked ones', async () => {
    await grocery.DELETE(request('/api/grocery?id=x', { method: 'DELETE' }));
    expect(lastForward(fetchMock)).toMatchObject({ url: `${BACKEND}/api/grocery/items/x`, method: 'DELETE' });
    await grocery.DELETE(request('/api/grocery?checked=true', { method: 'DELETE' }));
    expect(lastForward(fetchMock)).toMatchObject({ url: `${BACKEND}/api/grocery/checked`, method: 'DELETE' });
  });

  it('validates ids and bodies', async () => {
    const results = await Promise.all([
      grocery.POST(request('/api/grocery', { method: 'POST', body: '{' })),
      grocery.PATCH(jsonRequest('/api/grocery', 'PATCH', {})),
      grocery.PATCH(request('/api/grocery?id=1', { method: 'PATCH', body: '{' })),
      grocery.DELETE(request('/api/grocery', { method: 'DELETE' })),
    ]);
    expect(results.map((r) => r.status)).toEqual([400, 400, 400, 400]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('passes backend errors through', async () => {
    backendReplies(fetchMock, { success: false, error: 'Item not found' }, 404);
    const res = await grocery.PATCH(jsonRequest('/api/grocery?id=x', 'PATCH', { checked: false }));
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ success: false, error: 'Item not found' });
  });
});

describe('/api/meal-plans', () => {
  it('GET forwards the date range', async () => {
    await mealPlans.GET(request('/api/meal-plans?from=2024-01-01&to=2024-01-07'));
    expect(lastForward(fetchMock).url).toBe(
      `${BACKEND}/api/meal-plans?from=2024-01-01&to=2024-01-07`
    );
    await mealPlans.GET(request('/api/meal-plans'));
    expect(lastForward(fetchMock).url).toBe(`${BACKEND}/api/meal-plans?from=&to=`);
  });

  it('POST, PUT and DELETE forward to the right urls', async () => {
    await mealPlans.POST(jsonRequest('/api/meal-plans', 'POST', { recipeId: 'r', date: '2024-01-01' }));
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/meal-plans`,
      method: 'POST',
      body: { recipeId: 'r', date: '2024-01-01' },
    });
    await mealPlans.PUT(jsonRequest('/api/meal-plans?id=p1', 'PUT', { date: '2024-01-02' }));
    expect(lastForward(fetchMock)).toMatchObject({ url: `${BACKEND}/api/meal-plans/p1`, method: 'PUT' });
    await mealPlans.DELETE(request('/api/meal-plans?id=p1', { method: 'DELETE' }));
    expect(lastForward(fetchMock)).toMatchObject({ url: `${BACKEND}/api/meal-plans/p1`, method: 'DELETE' });
  });

  it('validates ids and bodies', async () => {
    const results = await Promise.all([
      mealPlans.POST(request('/api/meal-plans', { method: 'POST', body: '{' })),
      mealPlans.PUT(jsonRequest('/api/meal-plans', 'PUT', {})),
      mealPlans.PUT(request('/api/meal-plans?id=1', { method: 'PUT', body: '{' })),
      mealPlans.DELETE(request('/api/meal-plans', { method: 'DELETE' })),
    ]);
    expect(results.map((r) => r.status)).toEqual([400, 400, 400, 400]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('/api/planned', () => {
  it('GET, POST and DELETE forward to the backend', async () => {
    await planned.GET();
    expect(lastForward(fetchMock)).toMatchObject({ url: `${BACKEND}/api/planned`, method: 'GET' });
    await planned.POST(jsonRequest('/api/planned', 'POST', { recipeId: 'r1' }));
    expect(lastForward(fetchMock)).toMatchObject({
      url: `${BACKEND}/api/planned`,
      method: 'POST',
      body: { recipeId: 'r1' },
    });
    await planned.DELETE(request('/api/planned?id=r1', { method: 'DELETE' }));
    expect(lastForward(fetchMock)).toMatchObject({ url: `${BACKEND}/api/planned/r1`, method: 'DELETE' });
  });

  it('validates the id and body', async () => {
    expect((await planned.POST(request('/api/planned', { method: 'POST', body: '{' }))).status).toBe(400);
    expect((await planned.DELETE(request('/api/planned', { method: 'DELETE' }))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
