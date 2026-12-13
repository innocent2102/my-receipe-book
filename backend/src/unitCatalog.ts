import type { Database } from 'better-sqlite3';
import { forgetName, listNames, rememberNames } from './nameCatalog.js';

const TABLE = 'unit_catalog';

/** Adds any new ingredient units to the user's catalog; existing entries keep their spelling. */
export function rememberUnits(db: Database, userId: string, units: string[]): void {
  rememberNames(db, TABLE, userId, units);
}

/** Removes a unit from the user's catalog. Returns true when an entry was deleted. */
export function forgetUnit(db: Database, userId: string, unit: string): boolean {
  return forgetName(db, TABLE, userId, unit);
}

/** Returns the user's known units, optionally filtered by a search term. */
export function listUnits(db: Database, userId: string, query?: string): string[] {
  return listNames(db, TABLE, userId, query);
}

/**
 * Seeds the catalog from units already used in recipe ingredients, so the autocomplete is
 * useful straight away for books created before this table existed. Inserts ignore
 * conflicts, which makes running it on every startup harmless.
 */
export function seedUnitsFromRecipes(db: Database): void {
  const rows = db
    .prepare(
      `SELECT DISTINCT r.user_id AS user_id, i.unit AS unit
       FROM ingredients i JOIN recipes r ON r.id = i.recipe_id
       WHERE r.user_id IS NOT NULL AND r.user_id != '' AND TRIM(i.unit) != ''`
    )
    .all() as { user_id: string; unit: string }[];

  const byUser = new Map<string, string[]>();
  for (const row of rows) {
    const known = byUser.get(row.user_id) ?? [];
    known.push(row.unit);
    byUser.set(row.user_id, known);
  }

  for (const [userId, units] of byUser) {
    rememberNames(db, TABLE, userId, units);
  }
}
