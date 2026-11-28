import { NextRequest } from 'next/server';
import { vi, type Mock } from 'vitest';

export const BACKEND = 'http://backend.test';
export const SECRET = 'proxy-secret';

export const session = (id = 'user-1') => ({ user: { id }, expires: '2999-01-01' });

/** Points the proxies at a fake backend and replaces fetch with a mock. */
export function setupBackend(): Mock {
  vi.stubEnv('BACKEND_URL', `${BACKEND}/`);
  vi.stubEnv('RECIPES_PROXY_SECRET', SECRET);
  const fetchMock = vi.fn();
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

export function backendReplies(fetchMock: Mock, body: unknown, status = 200) {
  fetchMock.mockResolvedValue(
    new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })
  );
}

export function request(path: string, init?: { method?: string; body?: string; headers?: Record<string, string> }) {
  return new NextRequest(new URL(path, 'http://localhost'), init);
}

export function jsonRequest(path: string, method: string, body: unknown) {
  return request(path, {
    method,
    body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json' },
  });
}

export function lastForward(fetchMock: Mock) {
  const [url, init = {}] = fetchMock.mock.calls[fetchMock.mock.calls.length - 1] as [
    string,
    RequestInit | undefined,
  ];
  const headers = (init.headers ?? {}) as Record<string, string>;
  const body =
    typeof init.body === 'string' ? JSON.parse(init.body) : (init.body as unknown) ?? undefined;
  return { url, method: init.method ?? 'GET', headers, body, init };
}

export const proxyHeaders = (userId = 'user-1') => ({
  'X-User-Id': userId,
  'X-Recipes-Proxy-Secret': SECRET,
});

export function resetBackend() {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
}
