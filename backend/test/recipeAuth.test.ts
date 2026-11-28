import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { requireRecipeUser } from '../src/recipeAuth.js';

function fakeRequest(headers: Record<string, string>): Request {
  const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { get: (name: string) => lower[name.toLowerCase()] } as unknown as Request;
}

function fakeResponse() {
  const res = {
    status: vi.fn(),
    json: vi.fn(),
  };
  res.status.mockReturnValue(res);
  res.json.mockReturnValue(res);
  return res;
}

afterEach(() => {
  delete process.env.RECIPES_PROXY_SECRET;
});

describe('requireRecipeUser', () => {
  it('returns the trimmed user id', () => {
    const res = fakeResponse();
    expect(requireRecipeUser(fakeRequest({ 'X-User-Id': '  alice ' }), res as unknown as Response)).toBe('alice');
    expect(res.status).not.toHaveBeenCalled();
  });

  it.each<Record<string, string>>([{}, { 'x-user-id': '   ' }])('responds 401 without a user (%j)', (headers) => {
    const res = fakeResponse();
    expect(requireRecipeUser(fakeRequest(headers), res as unknown as Response)).toBeNull();
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json).toHaveBeenCalledWith({ success: false, error: 'Missing user' });
  });

  describe('with RECIPES_PROXY_SECRET set', () => {
    it.each([
      ['missing', {}],
      ['wrong', { 'x-recipes-proxy-secret': 'nope' }],
    ])('rejects a %s secret before looking at the user', (_label, secretHeader) => {
      process.env.RECIPES_PROXY_SECRET = ' s3cret ';
      const res = fakeResponse();
      const req = fakeRequest({ 'x-user-id': 'alice', ...secretHeader });
      expect(requireRecipeUser(req, res as unknown as Response)).toBeNull();
      expect(res.status).toHaveBeenCalledWith(401);
      expect(res.json).toHaveBeenCalledWith({ success: false, error: 'Unauthorized' });
    });

    it('accepts the matching secret', () => {
      process.env.RECIPES_PROXY_SECRET = ' s3cret ';
      const res = fakeResponse();
      const req = fakeRequest({ 'x-user-id': 'alice', 'x-recipes-proxy-secret': 's3cret' });
      expect(requireRecipeUser(req, res as unknown as Response)).toBe('alice');
    });

    it('ignores a blank secret', () => {
      process.env.RECIPES_PROXY_SECRET = '   ';
      const res = fakeResponse();
      expect(requireRecipeUser(fakeRequest({ 'x-user-id': 'alice' }), res as unknown as Response)).toBe('alice');
    });
  });
});
