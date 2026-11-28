import { vi } from 'vitest';

/** Shared state behind the global `next/navigation` and `next-auth/react` mocks (see setup.ts). */
export const router = {
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  refresh: vi.fn(),
  prefetch: vi.fn(),
};

export const navigation: {
  pathname: string | null;
  searchParams: URLSearchParams;
  params: Record<string, string>;
} = {
  pathname: '/',
  searchParams: new URLSearchParams(),
  params: {},
};

type SessionState = {
  data: { user?: { id?: string; name?: string | null; email?: string | null; image?: string | null }; expires?: string } | null;
  status: 'authenticated' | 'unauthenticated' | 'loading';
  update?: () => Promise<unknown>;
};

export const sessionState: SessionState = { data: null, status: 'unauthenticated' };

export const signIn = vi.fn();
export const signOut = vi.fn();
export const getSession = vi.fn(async (): Promise<unknown> => null);
export const getProviders = vi.fn(async (): Promise<unknown> => null);

export function signedIn(user: NonNullable<SessionState['data']>['user'] = { id: 'u1', name: 'Ada Lovelace', email: 'ada@example.com' }) {
  sessionState.data = { user, expires: '2999-01-01' };
  sessionState.status = 'authenticated';
}

export function resetNextMocks() {
  Object.values(router).forEach((fn) => fn.mockReset());
  navigation.pathname = '/';
  navigation.searchParams = new URLSearchParams();
  navigation.params = {};
  sessionState.data = null;
  sessionState.status = 'unauthenticated';
  signIn.mockReset();
  signOut.mockReset();
  getSession.mockReset().mockResolvedValue(null);
  getProviders.mockReset().mockResolvedValue(null);
}
