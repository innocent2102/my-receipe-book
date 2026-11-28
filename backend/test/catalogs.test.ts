import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { initDatabase } from '../src/database.js';
import {
  catalogNameKey,
  forgetName,
  listNames,
  rememberNames,
} from '../src/nameCatalog.js';
import {
  forgetIngredientName,
  ingredientNameKey,
  listIngredientNames,
  rememberIngredientNames,
} from '../src/ingredientCatalog.js';
import { forgetTag, listTags, rememberTags, seedTagsFromRecipes } from '../src/tagCatalog.js';
import { db, insertRecipeRow } from './helpers.js';

beforeAll(async () => {
  await initDatabase();
});

beforeEach(() => {
  db().exec('DELETE FROM ingredient_catalog; DELETE FROM tag_catalog; DELETE FROM recipes;');
});

describe('catalogNameKey', () => {
  it('ignores case and surrounding/repeated whitespace', () => {
    expect(catalogNameKey('  Olive \t  Oil ')).toBe('olive oil');
    expect(ingredientNameKey('Olive Oil')).toBe(catalogNameKey('olive  oil'));
  });
});

describe('nameCatalog', () => {
  const TABLE = 'ingredient_catalog';

  it('stores names once per key, keeping the first spelling', () => {
    rememberNames(db(), TABLE, 'u1', ['Olive  Oil', 'olive oil', '  ', 'Salt']);
    rememberNames(db(), TABLE, 'u1', ['OLIVE OIL', 42 as unknown as string]);
    expect(listNames(db(), TABLE, 'u1')).toEqual(['Olive Oil', 'Salt']);
  });

  it('scopes names per user', () => {
    rememberNames(db(), TABLE, 'u1', ['Salt']);
    rememberNames(db(), TABLE, 'u2', ['Pepper']);
    expect(listNames(db(), TABLE, 'u1')).toEqual(['Salt']);
    expect(listNames(db(), TABLE, 'u2')).toEqual(['Pepper']);
  });

  it('sorts by key and filters by a case-insensitive substring', () => {
    rememberNames(db(), TABLE, 'u1', ['banana', 'Apple', 'Pineapple', 'cherry']);
    expect(listNames(db(), TABLE, 'u1')).toEqual(['Apple', 'banana', 'cherry', 'Pineapple']);
    expect(listNames(db(), TABLE, 'u1', ' APPLE ')).toEqual(['Apple', 'Pineapple']);
    expect(listNames(db(), TABLE, 'u1', '   ')).toHaveLength(4);
  });

  it('treats LIKE wildcards in the search literally', () => {
    rememberNames(db(), TABLE, 'u1', ['100% juice', 'apple', 'a_b', 'back\\slash']);
    expect(listNames(db(), TABLE, 'u1', '%')).toEqual(['100% juice']);
    expect(listNames(db(), TABLE, 'u1', '_')).toEqual(['a_b']);
    expect(listNames(db(), TABLE, 'u1', '\\')).toEqual(['back\\slash']);
  });

  it('forgets a name regardless of spelling and reports whether it existed', () => {
    rememberNames(db(), TABLE, 'u1', ['Olive Oil']);
    expect(forgetName(db(), TABLE, 'u2', 'olive oil')).toBe(false);
    expect(forgetName(db(), TABLE, 'u1', '   ')).toBe(false);
    expect(forgetName(db(), TABLE, 'u1', ' OLIVE  oil')).toBe(true);
    expect(forgetName(db(), TABLE, 'u1', 'olive oil')).toBe(false);
    expect(listNames(db(), TABLE, 'u1')).toEqual([]);
  });
});

describe('ingredient and tag catalogs', () => {
  it('are stored separately', () => {
    rememberIngredientNames(db(), 'u1', ['Flour']);
    rememberTags(db(), 'u1', ['Vegan']);

    expect(listIngredientNames(db(), 'u1')).toEqual(['Flour']);
    expect(listTags(db(), 'u1')).toEqual(['Vegan']);
    expect(listIngredientNames(db(), 'u1', 'veg')).toEqual([]);
    expect(listTags(db(), 'u1', 'veg')).toEqual(['Vegan']);

    expect(forgetIngredientName(db(), 'u1', 'Vegan')).toBe(false);
    expect(forgetTag(db(), 'u1', 'Vegan')).toBe(true);
    expect(forgetIngredientName(db(), 'u1', 'flour')).toBe(true);
  });
});

describe('seedTagsFromRecipes', () => {
  it("adds tags saved on each user's recipes, skipping malformed and ownerless rows", () => {
    insertRecipeRow({ id: 'r1', userId: 'u1', tags: JSON.stringify(['Dinner', 'Quick', 5]) });
    insertRecipeRow({ id: 'r2', userId: 'u1', tags: JSON.stringify(['dinner', 'Vegan']) });
    insertRecipeRow({ id: 'r3', userId: 'u2', tags: JSON.stringify(['Soup']) });
    insertRecipeRow({ id: 'r4', userId: 'u2', tags: 'not json' });
    insertRecipeRow({ id: 'r5', userId: 'u2', tags: JSON.stringify({ a: 1 }) });
    insertRecipeRow({ id: 'r6', userId: null, tags: JSON.stringify(['Legacy']) });
    rememberTags(db(), 'u1', ['Existing']);

    seedTagsFromRecipes(db());
    seedTagsFromRecipes(db());

    expect(listTags(db(), 'u1')).toEqual(['Dinner', 'Existing', 'Quick', 'Vegan']);
    expect(listTags(db(), 'u2')).toEqual(['Soup']);
  });
});
