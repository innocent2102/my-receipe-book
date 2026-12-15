import { describe, expect, it } from 'vitest';
import { parseIngredientLine, parseIngredientLines } from '../src/recipeImport/ingredientParser.js';

describe('parseIngredientLine', () => {
  describe('leading quantities', () => {
    it.each([
      ['200 g flour', { name: 'flour', amount: 200, unit: 'g' }],
      ['200g flour', { name: 'flour', amount: 200, unit: 'g' }],
      ['1,5 kg ziemniaków', { name: 'ziemniaków', amount: 1.5, unit: 'kg' }],
      ['1.5 cups milk', { name: 'milk', amount: 1.5, unit: 'cup' }],
      ['3/4 cup sugar', { name: 'sugar', amount: 0.75, unit: 'cup' }],
      ['1/3 cup oil', { name: 'oil', amount: 0.333, unit: 'cup' }],
      ['1 1/2 cups flour, sifted', { name: 'flour, sifted', amount: 1.5, unit: 'cup' }],
      ['½ tsp salt', { name: 'salt', amount: 0.5, unit: 'tsp' }],
      ['1½ szklanki mleka', { name: 'mleka', amount: 1.5, unit: 'szklanka' }],
      ['2 eggs', { name: 'eggs', amount: 2, unit: '' }],
    ])('%s', (line, expected) => {
      expect(parseIngredientLine(line)).toEqual(expected);
    });
  });

  describe('ranges keep the lower bound', () => {
    it.each([
      ['2-3 łyżki oliwy', { name: 'oliwy', amount: 2, unit: 'łyżka' }],
      ['2 – 3 cloves garlic', { name: 'garlic', amount: 2, unit: 'clove' }],
      ['2 to 3 tbsp butter', { name: 'butter', amount: 2, unit: 'tbsp' }],
      ['1 do 2 szczypty soli', { name: 'soli', amount: 1, unit: 'szczypta' }],
    ])('%s', (line, expected) => {
      expect(parseIngredientLine(line)).toEqual(expected);
    });
  });

  describe('units', () => {
    it.each([
      ['2 Tbsp. sugar', 'tbsp', 'sugar'],
      ['2 szt. jajek', 'szt', 'jajek'],
      ['10 dkg drożdży', 'dag', 'drożdży'],
      ['1 kilo jabłek', 'kg', 'jabłek'],
      ['3 lyzki cukru', 'łyżka', 'cukru'],
      ['1 ząbek czosnku', 'ząbek', 'czosnku'],
      ['1 opakowanie makaronu', 'opakowanie', 'makaronu'],
      ['2 pounds beef', 'lb', 'beef'],
    ])('%s', (line, unit, name) => {
      expect(parseIngredientLine(line)).toMatchObject({ unit, name });
    });
  });

  it('drops the "of" / "z" connector', () => {
    expect(parseIngredientLine('2 cups of flour')).toEqual({ name: 'flour', amount: 2, unit: 'cup' });
    expect(parseIngredientLine('1 szklanka z cukrem')).toEqual({
      name: 'cukrem',
      amount: 1,
      unit: 'szklanka',
    });
  });

  it('collapses doubled parentheses around notes', () => {
    expect(parseIngredientLine('Green onions ((to garnish))')).toEqual({
      name: 'Green onions (to garnish)',
      amount: 0,
      unit: '',
    });
    expect(parseIngredientLine('2 cups rice (( cooked ))')).toEqual({ name: 'rice (cooked)', amount: 2, unit: 'cup' });
    expect(parseIngredientLine('1 onion (diced) (optional)')).toEqual({
      name: 'onion (diced) (optional)',
      amount: 1,
      unit: '',
    });
  });

  it('strips list bullets and collapses whitespace', () => {
    expect(parseIngredientLine('•  2   eggs')).toEqual({ name: 'eggs', amount: 2, unit: '' });
    expect(parseIngredientLine('- 100 ml   cream')).toEqual({ name: 'cream', amount: 100, unit: 'ml' });
  });

  describe('trailing quantities', () => {
    it.each([
      ['mąka pszenna 300 g', { name: 'mąka pszenna', amount: 300, unit: 'g' }],
      ['soda oczyszczona 1 płaska łyżeczka', { name: 'soda oczyszczona', amount: 1, unit: 'łyżeczka' }],
      ['jajka 3', { name: 'jajka', amount: 3, unit: '' }],
      ['cukier ½', { name: 'cukier', amount: 0.5, unit: '' }],
      ['masło 1/2 kostki', { name: 'masło', amount: 0.5, unit: 'kostka' }],
    ])('%s', (line, expected) => {
      expect(parseIngredientLine(line)).toEqual(expected);
    });

    it('keeps the whole line when the trailing word is not a unit', () => {
      expect(parseIngredientLine('pieprz 1 szczypta duża')).toEqual({
        name: 'pieprz 1 szczypta duża',
        amount: 0,
        unit: '',
      });
    });
  });

  it('keeps unparseable lines whole with amount 0', () => {
    expect(parseIngredientLine('salt to taste')).toEqual({ name: 'salt to taste', amount: 0, unit: '' });
  });

  it('keeps a bare number as the name instead of losing it', () => {
    expect(parseIngredientLine('2')).toEqual({ name: '2', amount: 0, unit: '' });
    expect(parseIngredientLine('2 g')).toEqual({ name: '2 g', amount: 0, unit: '' });
  });

  it('returns null for blank lines', () => {
    expect(parseIngredientLine('')).toBeNull();
    expect(parseIngredientLine('   ')).toBeNull();
    expect(parseIngredientLine(' - ')).toBeNull();
  });
});

describe('parseIngredientLines', () => {
  it('parses every line and drops blank ones', () => {
    expect(parseIngredientLines(['1 egg', '', '50 g sugar'])).toEqual([
      { name: 'egg', amount: 1, unit: '' },
      { name: 'sugar', amount: 50, unit: 'g' },
    ]);
  });
});
