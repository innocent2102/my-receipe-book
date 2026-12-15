import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setAiEntitlementPolicy } from '../src/aiFeatures.js';
import { type Api, asUser, setupApi } from './helpers.js';

let api: Api;
let restorePolicy: (() => void) | null = null;

beforeAll(async () => {
  api = await setupApi();
});

afterEach(() => {
  restorePolicy?.();
  restorePolicy = null;
  vi.unstubAllEnvs();
});

describe('GET /api/ai-features', () => {
  it('reports every AI feature as unavailable when no AI is configured', async () => {
    vi.stubEnv('OPENAI_API_KEY', '');

    const res = await api.get('/api/ai-features').set(asUser('ai-none'));

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      success: true,
      data: { url_import_fallback: false, url_import_retry: false, photo_import: false, image_search: false, calorie_estimate: false, youtube_import: false },
    });
  });

  it('reports every AI feature as available when AI is configured', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');

    const res = await api.get('/api/ai-features').set(asUser('ai-all'));

    expect(res.body.data).toEqual({ url_import_fallback: true, url_import_retry: true, photo_import: true, image_search: true, calorie_estimate: true, youtube_import: true });
  });

  it('applies the entitlement policy per user and feature', async () => {
    vi.stubEnv('OPENAI_API_KEY', 'sk-test');
    restorePolicy = setAiEntitlementPolicy(
      (userId, feature) => userId === 'ai-paid' || feature === 'url_import_fallback'
    );

    const free = await api.get('/api/ai-features').set(asUser('ai-free'));
    const paid = await api.get('/api/ai-features').set(asUser('ai-paid'));

    expect(free.body.data).toEqual({ url_import_fallback: true, url_import_retry: false, photo_import: false, image_search: false, calorie_estimate: false, youtube_import: false });
    expect(paid.body.data).toEqual({ url_import_fallback: true, url_import_retry: true, photo_import: true, image_search: true, calorie_estimate: true, youtube_import: true });
  });
});
