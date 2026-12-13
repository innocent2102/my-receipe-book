import Database from 'better-sqlite3';
import { beforeAll, describe, expect, it } from 'vitest';
import { getDatabase, initDatabase, isDbAvailable } from '../src/database.js';

/** Builds a database in the oldest known shape before the app touches it. */
function createLegacyDatabase(file: string) {
  const legacy = new Database(file);
  legacy.exec(`
    CREATE TABLE recipes (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      description TEXT,
      prep_time INTEGER,
      cook_time INTEGER,
      servings INTEGER,
      tags TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE TABLE grocery_lists (id TEXT PRIMARY KEY, name TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE grocery_items (
      id TEXT PRIMARY KEY, grocery_list_id TEXT NOT NULL, name TEXT NOT NULL,
      amount REAL NOT NULL, unit TEXT NOT NULL, checked INTEGER DEFAULT 0, recipe_id TEXT
    );
    CREATE TABLE meal_plans (id TEXT PRIMARY KEY, recipe_id TEXT NOT NULL, date TEXT NOT NULL);
    CREATE TABLE planned_recipes (id TEXT PRIMARY KEY, user_id TEXT NOT NULL, recipe_id TEXT NOT NULL, created_at TEXT NOT NULL);
    INSERT INTO recipes (id, title, tags, created_at, updated_at)
      VALUES ('old', 'Old recipe', '["Classic"]', '2020-01-01', '2020-01-01');
    INSERT INTO meal_plans (id, recipe_id, date) VALUES ('p1', 'old', '2020-01-01');
    INSERT INTO planned_recipes (id, user_id, recipe_id, created_at) VALUES ('pl1', 'u1', 'old', '2020-01-01');
  `);
  legacy.close();
}

const columns = (table: string) =>
  (getDatabase().prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);

describe('initDatabase', () => {
  beforeAll(async () => {
    createLegacyDatabase(process.env.DATABASE_PATH as string);
    expect(await initDatabase()).toBe(true);
  });

  it('reports the database as available', () => {
    expect(isDbAvailable()).toBe(true);
  });

  it('adds the columns introduced after the first release', () => {
    expect(columns('recipes')).toEqual(
      expect.arrayContaining(['user_id', 'video_url', 'source_url', 'image_url'])
    );
    expect(columns('grocery_lists')).toContain('user_id');
    expect(columns('grocery_items')).toContain('created_at');
  });

  it('keeps existing recipes as ownerless legacy rows', () => {
    expect(getDatabase().prepare('SELECT title, user_id FROM recipes').all()).toEqual([
      { title: 'Old recipe', user_id: null },
    ]);
  });

  it('rebuilds the never-used legacy meal_plans table', () => {
    expect(columns('meal_plans')).toEqual(
      expect.arrayContaining(['user_id', 'recipe_id', 'date', 'time', 'created_at'])
    );
    expect(getDatabase().prepare('SELECT COUNT(*) AS n FROM meal_plans').get()).toEqual({ n: 0 });
  });

  const tables = () =>
    (
      getDatabase().prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`).all() as { name: string }[]
    ).map((t) => t.name);

  it('creates the newer tables', () => {
    expect(tables()).toEqual(
      expect.arrayContaining([
        'ingredients',
        'instructions',
        'ingredient_catalog',
        'tag_catalog',
        'unit_catalog',
        'catalog_dismissed',
        'recipe_shares',
        'recipe_images',
      ])
    );
  });

  it('drops the retired planned_recipes ("To cook") table', () => {
    expect(tables()).not.toContain('planned_recipes');
  });

  it('is safe to run again', async () => {
    expect(await initDatabase()).toBe(true);
    expect(getDatabase().prepare('SELECT COUNT(*) AS n FROM recipes').get()).toEqual({ n: 1 });
  });
});
