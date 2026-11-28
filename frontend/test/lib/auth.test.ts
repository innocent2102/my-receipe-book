import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NextAuthOptions } from 'next-auth';

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

async function loadOptions(): Promise<NextAuthOptions> {
  return (await import('@/lib/auth')).authOptions;
}

type SessionCb = (args: { session: unknown; token: Record<string, unknown> }) => Promise<unknown>;
type JwtCb = (args: { token: Record<string, unknown>; user?: unknown }) => Promise<unknown>;

describe('authOptions', () => {
  it('registers Google only when both credentials are configured', async () => {
    vi.stubEnv('GOOGLE_CLIENT_ID', '');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', 'secret');
    expect((await loadOptions()).providers).toHaveLength(0);

    vi.resetModules();
    vi.stubEnv('GOOGLE_CLIENT_ID', ' id ');
    vi.stubEnv('GOOGLE_CLIENT_SECRET', ' secret ');
    const options = await loadOptions();
    expect(options.providers.map((p) => p.id)).toEqual(['google']);
    expect(options.pages?.signIn).toBe('/login');
  });

  it('copies the token subject (or id fallback) onto the session user', async () => {
    const session = (await loadOptions()).callbacks!.session as unknown as SessionCb;
    expect(await session({ session: { user: { name: 'A' } }, token: { sub: 's1', id: 'i1' } })).toEqual({
      user: { name: 'A', id: 's1' },
    });
    expect(await session({ session: { user: {} }, token: { id: 'i1' } })).toEqual({ user: { id: 'i1' } });
    expect(await session({ session: { user: {} }, token: {} })).toEqual({ user: {} });
    expect(await session({ session: { expires: 'x' }, token: { sub: 's' } })).toEqual({ expires: 'x' });
  });

  it('stores the user id on the token at sign-in', async () => {
    const jwt = (await loadOptions()).callbacks!.jwt as unknown as JwtCb;
    expect(await jwt({ token: { sub: 's' }, user: { id: 'u1' } })).toEqual({ sub: 's', id: 'u1' });
    expect(await jwt({ token: { sub: 's' } })).toEqual({ sub: 's' });
  });
});
