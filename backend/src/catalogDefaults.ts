import type { Database } from 'better-sqlite3';
import { catalogNameKey, forgetName, listNames } from './nameCatalog.js';

/**
 * Built-in starter suggestions for the autocomplete catalogs. They are not copied into the
 * user's catalog: every list request merges in the starters for the app language it was made
 * in, so switching the language switches the suggestions. Removing a starter records it in
 * `catalog_dismissed`, which keeps it hidden in every language.
 */

export const CATALOG_LOCALES = ['pl', 'en'] as const;
export type CatalogLocale = (typeof CATALOG_LOCALES)[number];
export type CatalogKind = 'ingredients' | 'units' | 'tags';

const TABLES: Record<CatalogKind, string> = {
  ingredients: 'ingredient_catalog',
  units: 'unit_catalog',
  tags: 'tag_catalog',
};

export const DEFAULT_CATALOG_ENTRIES: Record<CatalogKind, Record<CatalogLocale, string[]>> = {
  ingredients: {
    en: [
      'all-purpose flour', 'apple', 'avocado', 'bacon', 'baking powder', 'baking soda', 'banana',
      'basil', 'bay leaf', 'beef', 'bell pepper', 'black pepper', 'bread', 'breadcrumbs',
      'broccoli', 'brown sugar', 'butter', 'cabbage', 'carrot', 'cauliflower', 'celery',
      'cheddar', 'chicken breast', 'chickpeas', 'chili flakes', 'cinnamon', 'cocoa powder',
      'coconut milk', 'cream', 'cucumber', 'cumin', 'dark chocolate', 'dill', 'egg', 'garlic',
      'ginger', 'ground beef', 'ham', 'honey', 'lemon', 'lentils', 'lettuce', 'lime',
      'mayonnaise', 'milk', 'minced pork', 'mozzarella', 'mushrooms', 'mustard', 'nutmeg',
      'oats', 'olive oil', 'onion', 'oregano', 'paprika', 'parmesan', 'parsley', 'pasta',
      'peas', 'pork', 'potato', 'powdered sugar', 'red onion', 'rice', 'rosemary', 'salmon',
      'salt', 'sour cream', 'soy sauce', 'spinach', 'spring onion', 'sugar', 'sunflower oil',
      'thyme', 'tomato', 'tomato paste', 'canned tomatoes', 'tuna', 'vanilla extract',
      'vegetable stock', 'vinegar', 'water', 'white wine', 'yeast', 'yogurt', 'zucchini',
    ],
    pl: [
      'awokado', 'banan', 'bazylia', 'boczek', 'brokuł', 'bułka tarta', 'cebula',
      'cebula czerwona', 'chleb', 'cukier', 'cukier puder', 'cukier brązowy', 'cukinia',
      'cynamon', 'cytryna', 'czekolada gorzka', 'czosnek', 'drożdże', 'cieciorka', 'groszek',
      'gałka muszkatołowa', 'imbir', 'jabłko', 'jajko', 'jogurt naturalny', 'kakao',
      'kalafior', 'kapusta', 'kasza gryczana', 'kmin rzymski', 'koncentrat pomidorowy',
      'koperek', 'liść laurowy', 'łosoś', 'majonez', 'makaron', 'marchew', 'masło', 'mąka pszenna',
      'mąka ziemniaczana', 'miód', 'mięso mielone', 'mleko', 'mleko kokosowe', 'mozzarella',
      'musztarda', 'natka pietruszki', 'ocet', 'ogórek', 'ogórek kiszony', 'olej rzepakowy',
      'oliwa z oliwek', 'oregano', 'papryka', 'papryka słodka mielona', 'parmezan', 'pieczarki',
      'pieprz czarny', 'pierś z kurczaka', 'pomidor', 'pomidory z puszki', 'por', 'proszek do pieczenia',
      'płatki owsiane', 'rozmaryn', 'ryż', 'sałata', 'schab', 'seler', 'ser żółty', 'ser biały',
      'soczewica', 'soda oczyszczona', 'sól', 'sos sojowy', 'szpinak', 'szczypiorek', 'szynka',
      'śmietana', 'śmietanka 30%', 'tymianek', 'tuńczyk', 'cukier waniliowy', 'bulion warzywny',
      'woda', 'wino białe', 'ziemniaki', 'ziele angielskie',
    ],
  },
  units: {
    en: [
      'g', 'kg', 'ml', 'l', 'tsp', 'tbsp', 'cup', 'pinch', 'pcs', 'clove', 'slice', 'can',
      'pack', 'bunch', 'handful', 'oz', 'lb', 'to taste',
    ],
    pl: [
      'g', 'dag', 'kg', 'ml', 'l', 'łyżeczka', 'łyżka', 'szklanka', 'szczypta', 'szt.', 'ząbek',
      'plaster', 'puszka', 'opakowanie', 'pęczek', 'garść', 'kostka', 'do smaku',
    ],
  },
  tags: {
    en: [
      'breakfast', 'lunch', 'dinner', 'dessert', 'snack', 'soup', 'salad', 'main course',
      'side dish', 'baking', 'drink', 'sauce', 'pasta', 'meat', 'fish', 'vegetarian', 'vegan',
      'gluten-free', 'quick', 'easy', 'healthy', 'party', 'for kids', 'christmas', 'easter',
    ],
    pl: [
      'śniadanie', 'obiad', 'kolacja', 'deser', 'przekąska', 'zupa', 'sałatka', 'danie główne',
      'dodatek', 'wypieki', 'napój', 'sos', 'makaron', 'mięso', 'ryba', 'wegetariańskie',
      'wegańskie', 'bez glutenu', 'szybkie', 'łatwe', 'zdrowe', 'impreza', 'dla dzieci',
      'boże narodzenie', 'wielkanoc',
    ],
  },
};

/** Returns the locale when it is one the defaults exist for, otherwise null. */
export function parseCatalogLocale(value: unknown): CatalogLocale | null {
  return typeof value === 'string' && (CATALOG_LOCALES as readonly string[]).includes(value)
    ? (value as CatalogLocale)
    : null;
}

function isDefaultEntry(kind: CatalogKind, nameKey: string): boolean {
  return CATALOG_LOCALES.some((locale) =>
    DEFAULT_CATALOG_ENTRIES[kind][locale].some((entry) => catalogNameKey(entry) === nameKey)
  );
}

/**
 * The user's own entries plus, when a locale is given, the starters in that language they have
 * not dismissed. Own entries win over a starter with the same key, keeping the user's spelling.
 */
export function listCatalog(
  db: Database,
  kind: CatalogKind,
  userId: string,
  query?: string,
  locale?: CatalogLocale | null
): string[] {
  const own = listNames(db, TABLES[kind], userId, query);
  if (!locale) return own;

  const dismissed = new Set(
    (
      db
        .prepare('SELECT name_key FROM catalog_dismissed WHERE user_id = ? AND catalog = ?')
        .all(userId, kind) as { name_key: string }[]
    ).map((row) => row.name_key)
  );
  const search = query?.trim() ? catalogNameKey(query) : '';
  const byKey = new Map<string, string>();

  for (const name of DEFAULT_CATALOG_ENTRIES[kind][locale]) {
    const key = catalogNameKey(name);
    if (!dismissed.has(key) && key.includes(search)) byKey.set(key, name);
  }
  for (const name of own) byKey.set(catalogNameKey(name), name);

  return [...byKey.entries()]
    .sort(([a], [b]) => a.localeCompare(b, locale))
    .map(([, name]) => name);
}

/**
 * Removes an entry from the user's suggestions: deletes their own entry and, for a built-in
 * starter, remembers the dismissal. Returns false when there was nothing to remove.
 */
export function forgetCatalogEntry(
  db: Database,
  kind: CatalogKind,
  userId: string,
  name: string
): boolean {
  const nameKey = catalogNameKey(name);
  if (!nameKey) return false;

  return db.transaction(() => {
    const removedOwn = forgetName(db, TABLES[kind], userId, name);
    if (!isDefaultEntry(kind, nameKey)) return removedOwn;

    const dismissed = db
      .prepare(
        `INSERT INTO catalog_dismissed (user_id, catalog, name_key, dismissed_at)
         VALUES (?, ?, ?, ?)
         ON CONFLICT (user_id, catalog, name_key) DO NOTHING`
      )
      .run(userId, kind, nameKey, new Date().toISOString());
    return removedOwn || dismissed.changes > 0;
  })();
}