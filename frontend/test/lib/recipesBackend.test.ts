import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  publicProxyHeaders,
  recipesBackendBaseUrl,
  recipesProxyHeaders,
} from '@/lib/recipesBackend';
import { getApiBaseUrl } from '@/lib/api';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('recipesBackend', () => {
  it('uses BACKEND_URL without a trailing slash, defaulting to localhost', () => {
    vi.stubEnv('BACKEND_URL', '');
    expect(recipesBackendBaseUrl()).toBe('http://localhost:3001');
    vi.stubEnv('BACKEND_URL', 'https://api.example.com/');
    expect(recipesBackendBaseUrl()).toBe('https://api.example.com');
  });

  it('sends only the user id when no proxy secret is configured', () => {
    vi.stubEnv('RECIPES_PROXY_SECRET', '   ');
    expect(recipesProxyHeaders('u1')).toEqual({ 'X-User-Id': 'u1' });
    expect(publicProxyHeaders()).toEqual({});
  });

  it('adds the trimmed proxy secret when configured', () => {
    vi.stubEnv('RECIPES_PROXY_SECRET', ' s3cret ');
    expect(recipesProxyHeaders('u1')).toEqual({
      'X-User-Id': 'u1',
      'X-Recipes-Proxy-Secret': 's3cret',
    });
    expect(publicProxyHeaders()).toEqual({ 'X-Recipes-Proxy-Secret': 's3cret' });
  });
});

describe('getApiBaseUrl', () => {
  it('reads NEXT_PUBLIC_API_URL and strips the trailing slash', () => {
    vi.stubEnv('NEXT_PUBLIC_API_URL', '');
    expect(getApiBaseUrl()).toBe('http://localhost:3001');
    vi.stubEnv('NEXT_PUBLIC_API_URL', 'https://x.test/');
    expect(getApiBaseUrl()).toBe('https://x.test');
  });
});
