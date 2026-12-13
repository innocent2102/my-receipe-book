import { describe, expect, it } from 'vitest';
import {
  convertAmount,
  formatIngredientAmount,
  isConvertibleUnit,
  normalizeIngredient,
  normalizeUnit,
  roundMetricAmount,
  roundUsAmount,
} from '@/lib/measurement';
import type { TranslationKey } from '@/i18n/translations';
import { tr } from '../utils/render';

const en = (key: TranslationKey) => tr(key, {}, 'en');
const pl = (key: TranslationKey) => tr(key, {}, 'pl');

describe('normalizeUnit', () => {
  it.each([
    ['g', 'g'],
    ['Grams', 'g'],
    ['gramów', 'g'],
    ['dkg', 'dag'],
    ['Tbsp.', 'tbsp'],
    ['łyżki', 'tbsp'],
    ['łyżeczek', 'tsp'],
    [' fl.  oz ', 'fl-oz'],
    ['Cups', 'cup'],
    ['szklanki', 'szklanka'],
    ['szt.', 'piece'],
    ['funty', 'lb'],
  ])('recognises %j as %s', (raw, id) => {
    expect(normalizeUnit(raw)?.id).toBe(id);
  });

  it('returns undefined for empty or unknown units', () => {
    expect(normalizeUnit('')).toBeUndefined();
    expect(normalizeUnit(undefined)).toBeUndefined();
    expect(normalizeUnit('smidgen')).toBeUndefined();
  });
});

describe('normalizeIngredient', () => {
  it('trims the row and recognises the unit', () => {
    expect(normalizeIngredient({ name: '  plain   flour ', amount: 2, unit: ' Cups ' })).toMatchObject({
      name: 'plain flour',
      amount: 2,
      unitText: 'Cups',
      unit: { id: 'cup', dimension: 'volume', system: 'us' },
    });
  });

  it('treats missing, negative and non-finite amounts as no amount', () => {
    expect(normalizeIngredient({ name: 'Salt' })).toMatchObject({ amount: 0, unitText: '', unit: undefined });
    expect(normalizeIngredient({ name: 'Salt', amount: -1 }).amount).toBe(0);
    expect(normalizeIngredient({ name: 'Salt', amount: Number.NaN }).amount).toBe(0);
  });
});

describe('convertAmount', () => {
  it('converts US amounts to metric, picking a readable unit', () => {
    expect(convertAmount(1, 'lb', 'metric')).toMatchObject({ unit: { id: 'g' } });
    expect(convertAmount(1, 'lb', 'metric')!.amount).toBeCloseTo(453.59, 2);
    expect(convertAmount(5, 'cups', 'metric')).toMatchObject({ unit: { id: 'l' } });
    expect(convertAmount(5, 'cups', 'metric')!.amount).toBeCloseTo(1.183, 3);
  });

  it('converts metric amounts to US, picking a readable unit', () => {
    expect(convertAmount(30, 'ml', 'us')).toMatchObject({ unit: { id: 'tbsp' } });
    expect(convertAmount(10, 'ml', 'us')).toMatchObject({ unit: { id: 'tsp' } });
    expect(convertAmount(1, 'szklanka', 'us')).toMatchObject({ unit: { id: 'cup' } });
    expect(convertAmount(1, 'l', 'us')).toMatchObject({ unit: { id: 'qt' } });
    expect(convertAmount(100, 'g', 'us')).toMatchObject({ unit: { id: 'oz' } });
    expect(convertAmount(1, 'kg', 'us')).toMatchObject({ unit: { id: 'lb' } });
  });

  it('leaves amounts alone when nothing should change', () => {
    expect(convertAmount(500, 'g', 'original')).toBeNull();
    expect(convertAmount(500, 'g', 'metric')).toBeNull();
    expect(convertAmount(2, 'cups', 'us')).toBeNull();
    expect(convertAmount(2, 'tbsp', 'metric')).toBeNull();
    expect(convertAmount(2, 'cloves', 'us')).toBeNull();
    expect(convertAmount(2, 'smidgen', 'us')).toBeNull();
    expect(convertAmount(0, 'g', 'us')).toBeNull();
  });

  it('knows which units can be converted', () => {
    expect(isConvertibleUnit('g')).toBe(true);
    expect(isConvertibleUnit('cup')).toBe(true);
    expect(isConvertibleUnit('łyżka')).toBe(false);
    expect(isConvertibleUnit('szt')).toBe(false);
    expect(isConvertibleUnit('')).toBe(false);
  });
});

describe('rounding', () => {
  it('rounds US amounts to kitchen fractions and never down to nothing', () => {
    expect(roundUsAmount(1.49, 'en')).toEqual({ value: 1.5, text: '1 ½' });
    expect(roundUsAmount(0.33, 'en')).toEqual({ value: 1 / 3, text: '⅓' });
    expect(roundUsAmount(2.96, 'en')).toEqual({ value: 3, text: '3' });
    expect(roundUsAmount(0.01, 'en')).toEqual({ value: 0.125, text: '⅛' });
    expect(roundUsAmount(12.6, 'en')).toEqual({ value: 13, text: '13' });
  });

  it('rounds metric amounts to what a scale or jug shows', () => {
    expect(roundMetricAmount(0.123)).toBe(0.12);
    expect(roundMetricAmount(7.09)).toBe(7.1);
    expect(roundMetricAmount(28.35)).toBe(28);
    expect(roundMetricAmount(453.6)).toBe(455);
    expect(roundMetricAmount(1234)).toBe(1230);
  });
});

describe('formatIngredientAmount', () => {
  it('keeps the recipe own amount and unit in the original system', () => {
    expect(formatIngredientAmount({ amount: 0.5, unit: ' l ' }, 'original', 'pl', pl)).toBe('0,5 l');
    expect(formatIngredientAmount({ amount: 0, unit: 'pinch' }, 'us', 'en', en)).toBe('pinch');
    expect(formatIngredientAmount({ amount: 2, unit: 'tbsp' }, 'metric', 'en', en)).toBe('2 tbsp');
  });

  it('formats converted amounts with localized, pluralized units', () => {
    expect(formatIngredientAmount({ amount: 1, unit: 'lb' }, 'metric', 'en', en)).toBe('455 g');
    expect(formatIngredientAmount({ amount: 2, unit: 'cups' }, 'metric', 'pl', pl)).toBe('475 ml');
    expect(formatIngredientAmount({ amount: 5, unit: 'cups' }, 'metric', 'pl', pl)).toBe('1,2 l');
    expect(formatIngredientAmount({ amount: 125, unit: 'ml' }, 'us', 'en', en)).toBe('½ cup');
    expect(formatIngredientAmount({ amount: 125, unit: 'ml' }, 'us', 'pl', pl)).toBe('½ kubka');
    expect(formatIngredientAmount({ amount: 3, unit: 'szklanki' }, 'us', 'en', en)).toBe('3 ⅛ cups');
    expect(formatIngredientAmount({ amount: 1, unit: 'szklanka' }, 'us', 'pl', pl)).toBe('1 kubek');
    expect(formatIngredientAmount({ amount: 30, unit: 'ml' }, 'us', 'pl', pl)).toBe('2 łyżki');
    expect(formatIngredientAmount({ amount: 1, unit: 'kg' }, 'us', 'en', en)).toBe('2 ¼ lb');
  });
});
