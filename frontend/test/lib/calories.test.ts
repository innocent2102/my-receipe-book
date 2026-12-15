import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  dayCalories,
  parseCaloriesInput,
  requestCalorieEstimate,
} from '@/lib/calories';
import { fetchCalls, jsonResponse, stubFetch } from '../utils/render';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('parseCaloriesInput', () => {
  it.each([
    ['', undefined],
    ['  ', undefined],
    ['450', 450],
    [' 1 ', 1],
    ['20000', 20000],
    ['0', null],
    ['20001', null],
    ['12.5', null],
    ['-3', null],
    ['abc', null],
  ])('%j -> %j', (input, expected) => {
    expect(parseCaloriesInput(input)).toBe(expected);
  });
});

describe('dayCalories', () => {
  it('adds up one serving per meal and counts meals without calories', () => {
    expect(dayCalories([{ calories: 450 }, { calories: 700 }, {}, { calories: 450 }])).toEqual({
      total: 1600,
      missing: 1,
    });
    expect(dayCalories([])).toEqual({ total: 0, missing: 0 });
  });

  it('multiplies each meal by its planned servings', () => {
    expect(dayCalories([{ calories: 450, servings: 2 }, { calories: 300 }, { servings: 3 }])).toEqual({
      total: 1200,
      missing: 1,
    });
  });
});

describe('requestCalorieEstimate', () => {
  it('posts the request and returns the estimate', async () => {
    const data = { caloriesPerServing: 420, totalCalories: 1680, servings: 4 };
    const fetchMock = stubFetch(() => jsonResponse({ success: true, data }));
    await expect(requestCalorieEstimate({ recipeId: 'r1' })).resolves.toEqual(data);
    expect(fetchCalls(fetchMock, 'POST', '/api/recipes/calorie-estimate')[0].body).toEqual({ recipeId: 'r1' });
  });

  it.each([
    [jsonResponse({ success: false, code: 'rate_limited' }, 429), 'rate_limited'],
    [jsonResponse({ success: false, code: 'no_estimate' }, 422), 'no_estimate'],
    [jsonResponse({ success: false, code: 'unknown' }, 500), 'generic'],
    [new Response('<html>', { status: 502 }), 'generic'],
  ])('maps a failed answer to a known code (%#)', async (response, code) => {
    stubFetch(() => response);
    await expect(requestCalorieEstimate({ recipeId: 'r1' })).rejects.toMatchObject({ code });
  });

  it('reports a network failure', async () => {
    stubFetch(() => {
      throw new TypeError('offline');
    });
    await expect(requestCalorieEstimate({ recipeId: 'r1' })).rejects.toMatchObject({ code: 'network' });
  });
});
