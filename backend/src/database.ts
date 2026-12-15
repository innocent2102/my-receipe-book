import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { seedTagsFromRecipes } from './tagCatalog.js';
import { seedUnitsFromRecipes } from './unitCatalog.js';
import { logger, reportError } from './logging/index.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let db: any = null;
let isDatabaseAvailable = false;
let dbInitAttempted = false;

async function tryLoadDatabase() {
  if (dbInitAttempted) {
    return isDatabaseAvailable;
  }
  
  dbInitAttempted = true;
  
  try {
    const Database = (await import('better-sqlite3')).default;
    // Point DATABASE_PATH at a persistent volume in production (e.g. /data/recipes.db).
    const dbPath = process.env.DATABASE_PATH
      ? path.resolve(process.env.DATABASE_PATH)
      : path.join(__dirname, '../data/recipes.db');
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    db = new Database(dbPath);
    logger.info('Using SQLite database', { dbPath });
    isDatabaseAvailable = true;
    return true;
  } catch (error: any) {
    logger.warn(
      'better-sqlite3 not available - database features are disabled. Install Visual Studio Build Tools and run: npm rebuild better-sqlite3',
      { reason: error.message }
    );
    isDatabaseAvailable = false;
    return false;
  }
}

export async function initDatabase() {
  const loaded = await tryLoadDatabase();
  
  if (!loaded || !db) {
    logger.warn('Database not available - skipping initialization');
    return false;
  }

  try {
    // Enable foreign keys
    db.pragma('foreign_keys = ON');

    // Create recipes table
    db.exec(`
      CREATE TABLE IF NOT EXISTS recipes (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        description TEXT,
        prep_time INTEGER,
        cook_time INTEGER,
        servings INTEGER,
        tags TEXT,
        video_url TEXT,
        source_url TEXT,
        image_url TEXT,
        user_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);

    const recipeColumns = db
      .prepare(`PRAGMA table_info(recipes)`)
      .all() as { name: string }[];
    if (!recipeColumns.some((c) => c.name === 'user_id')) {
      db.exec(`ALTER TABLE recipes ADD COLUMN user_id TEXT`);
    }
    if (!recipeColumns.some((c) => c.name === 'video_url')) {
      db.exec(`ALTER TABLE recipes ADD COLUMN video_url TEXT`);
    }
    if (!recipeColumns.some((c) => c.name === 'source_url')) {
      db.exec(`ALTER TABLE recipes ADD COLUMN source_url TEXT`);
    }
    if (!recipeColumns.some((c) => c.name === 'image_url')) {
      db.exec(`ALTER TABLE recipes ADD COLUMN image_url TEXT`);
    }
    // JSON list of "serve with" links: other recipes of the same user or external pages.
    if (!recipeColumns.some((c) => c.name === 'served_with')) {
      db.exec(`ALTER TABLE recipes ADD COLUMN served_with TEXT`);
    }
    // Calories (kcal) of one serving, typed by the user, imported or estimated by the AI.
    if (!recipeColumns.some((c) => c.name === 'calories')) {
      db.exec(`ALTER TABLE recipes ADD COLUMN calories INTEGER`);
    }
    // Who published an imported recipe, e.g. the website's or the YouTube channel's name.
    if (!recipeColumns.some((c) => c.name === 'source_name')) {
      db.exec(`ALTER TABLE recipes ADD COLUMN source_name TEXT`);
    }
    // The owner's own rating (1-5) and personal cooking notes; never shown on share links.
    if (!recipeColumns.some((c) => c.name === 'rating')) {
      db.exec(`ALTER TABLE recipes ADD COLUMN rating INTEGER`);
    }
    if (!recipeColumns.some((c) => c.name === 'notes')) {
      db.exec(`ALTER TABLE recipes ADD COLUMN notes TEXT`);
    }

    // Create ingredients table
    db.exec(`
      CREATE TABLE IF NOT EXISTS ingredients (
        id TEXT PRIMARY KEY,
        recipe_id TEXT NOT NULL,
        name TEXT NOT NULL,
        amount REAL NOT NULL,
        unit TEXT NOT NULL,
        position INTEGER NOT NULL DEFAULT 0,
        FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
      )
    `);

    const ingredientColumns = db.prepare('PRAGMA table_info(ingredients)').all() as { name: string }[];
    if (!ingredientColumns.some(({ name }) => name === 'position')) {
      // Legacy ingredients share position zero, so queries keep their insertion order by rowid.
      db.exec('ALTER TABLE ingredients ADD COLUMN position INTEGER NOT NULL DEFAULT 0');
    }

    // Create ingredient_catalog table (known ingredient names per user, for autocomplete)
    db.exec(`
      CREATE TABLE IF NOT EXISTS ingredient_catalog (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        name_key TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);

    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_ingredient_catalog_user_name
      ON ingredient_catalog (user_id, name_key)
    `);

    // Create tag_catalog table (known recipe tags per user, for autocomplete)
    db.exec(`
      CREATE TABLE IF NOT EXISTS tag_catalog (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        name_key TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);

    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_tag_catalog_user_name
      ON tag_catalog (user_id, name_key)
    `);

    // Create unit_catalog table (known ingredient units per user, for autocomplete)
    db.exec(`
      CREATE TABLE IF NOT EXISTS unit_catalog (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        name_key TEXT NOT NULL,
        created_at TEXT NOT NULL
      )
    `);

    db.exec(`
      CREATE UNIQUE INDEX IF NOT EXISTS idx_unit_catalog_user_name
      ON unit_catalog (user_id, name_key)
    `);

    // Built-in starter suggestions the user removed, so they stay hidden in every language.
    db.exec(`
      CREATE TABLE IF NOT EXISTS catalog_dismissed (
        user_id TEXT NOT NULL,
        catalog TEXT NOT NULL,
        name_key TEXT NOT NULL,
        dismissed_at TEXT NOT NULL,
        PRIMARY KEY (user_id, catalog, name_key)
      )
    `);

    // Create instructions table
    db.exec(`
      CREATE TABLE IF NOT EXISTS instructions (
        id TEXT PRIMARY KEY,
        recipe_id TEXT NOT NULL,
        step_number INTEGER NOT NULL,
        instruction TEXT NOT NULL,
        FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
      )
    `);

    // Cooking timers of a step as JSON ([{ seconds, maxSeconds?, text?, label? }]). NULL means
    // the recipe has no timer definitions yet, so the app detects them from the text.
    const instructionColumns = db.prepare('PRAGMA table_info(instructions)').all() as { name: string }[];
    if (!instructionColumns.some(({ name }) => name === 'timers')) {
      db.exec('ALTER TABLE instructions ADD COLUMN timers TEXT');
    }

    // Create grocery_lists table
    db.exec(`
      CREATE TABLE IF NOT EXISTS grocery_lists (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        user_id TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      )
    `);

    const groceryListColumns = db
      .prepare(`PRAGMA table_info(grocery_lists)`)
      .all() as { name: string }[];
    if (!groceryListColumns.some((c) => c.name === 'user_id')) {
      db.exec(`ALTER TABLE grocery_lists ADD COLUMN user_id TEXT`);
    }

    // Create grocery_items table
    db.exec(`
      CREATE TABLE IF NOT EXISTS grocery_items (
        id TEXT PRIMARY KEY,
        grocery_list_id TEXT NOT NULL,
        name TEXT NOT NULL,
        amount REAL NOT NULL,
        unit TEXT NOT NULL,
        checked INTEGER DEFAULT 0,
        recipe_id TEXT,
        created_at TEXT,
        FOREIGN KEY (grocery_list_id) REFERENCES grocery_lists(id) ON DELETE CASCADE,
        FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE SET NULL
      )
    `);

    const groceryItemColumns = db
      .prepare(`PRAGMA table_info(grocery_items)`)
      .all() as { name: string }[];
    if (!groceryItemColumns.some((c) => c.name === 'created_at')) {
      db.exec(`ALTER TABLE grocery_items ADD COLUMN created_at TEXT`);
    }

    // The "To cook" list was replaced by the meal planner; its table is removed.
    db.exec(`DROP TABLE IF EXISTS planned_recipes`);

    // Share links: an unguessable token makes one recipe readable without a session.
    db.exec(`
      CREATE TABLE IF NOT EXISTS recipe_shares (
        token TEXT PRIMARY KEY,
        recipe_id TEXT NOT NULL UNIQUE,
        user_id TEXT NOT NULL,
        created_at TEXT NOT NULL,
        FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
      )
    `);

    // Uploaded recipe photos. Rows are kept separate from `recipes` so the list query
    // never drags the binary data along; `image_url` points at `/api/images/<id>`.
    db.exec(`
      CREATE TABLE IF NOT EXISTS recipe_images (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        mime_type TEXT NOT NULL,
        data BLOB NOT NULL,
        created_at TEXT NOT NULL
      )
    `);

    // Meal planner: one row per recipe placed on a calendar day. The original table
    // was never written to, so a legacy row set (no user_id) is simply rebuilt.
    const mealPlanColumns = db
      .prepare(`PRAGMA table_info(meal_plans)`)
      .all() as { name: string }[];
    if (mealPlanColumns.length > 0 && !mealPlanColumns.some((c) => c.name === 'user_id')) {
      db.exec(`DROP TABLE meal_plans`);
    }

    db.exec(`
      CREATE TABLE IF NOT EXISTS meal_plans (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        recipe_id TEXT NOT NULL,
        date TEXT NOT NULL,
        time TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY (recipe_id) REFERENCES recipes(id) ON DELETE CASCADE
      )
    `);

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_meal_plans_user_date ON meal_plans(user_id, date)
    `);

    // How many servings of the recipe the meal is; NULL (older rows) means one.
    const planColumns = db.prepare(`PRAGMA table_info(meal_plans)`).all() as { name: string }[];
    if (!planColumns.some((c) => c.name === 'servings')) {
      db.exec(`ALTER TABLE meal_plans ADD COLUMN servings INTEGER`);
    }

    // App feedback: a star rating plus an optional comment, reviewed in the admin panel.
    db.exec(`
      CREATE TABLE IF NOT EXISTS feedback (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_email TEXT,
        rating INTEGER NOT NULL,
        comment TEXT,
        page TEXT,
        user_agent TEXT,
        created_at TEXT NOT NULL
      )
    `);

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_feedback_created_at ON feedback(created_at)
    `);

    // A user's report that a recipe import went wrong. `draft` is the imported recipe as
    // JSON (NULL when the import failed), so an admin can see what the importer produced.
    db.exec(`
      CREATE TABLE IF NOT EXISTS import_reports (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        user_email TEXT,
        method TEXT NOT NULL,
        source_url TEXT,
        ai_used INTEGER NOT NULL DEFAULT 0,
        error_code TEXT,
        comment TEXT,
        draft TEXT,
        created_at TEXT NOT NULL
      )
    `);

    db.exec(`
      CREATE INDEX IF NOT EXISTS idx_import_reports_created_at ON import_reports(created_at)
    `);

    // Per-user preferences that follow the user across devices (e.g. calorie tracking).
    db.exec(`
      CREATE TABLE IF NOT EXISTS user_settings (
        user_id TEXT PRIMARY KEY,
        calorie_tracking INTEGER NOT NULL DEFAULT 0,
        daily_calorie_limit INTEGER,
        updated_at TEXT NOT NULL
      )
    `);

    seedTagsFromRecipes(db);
    seedUnitsFromRecipes(db);

    logger.info('Database initialized successfully');
    return true;  } catch (error: any) {
    reportError(error, 'Database initialization failed');
    return false;
  }
}

export function getDatabase() {
  return db;
}

export function isDbAvailable() {
  return isDatabaseAvailable;
}

export default db;

