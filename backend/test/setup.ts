import fs from 'fs';
import os from 'os';
import path from 'path';
import { afterAll } from 'vitest';

// Each test file runs in its own module graph, so give it a private SQLite file.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recipe-book-test-'));
process.env.DATABASE_PATH = path.join(dir, 'recipes.db');
delete process.env.RECIPES_PROXY_SECRET;

afterAll(async () => {
  // Windows cannot delete a database file that is still open.
  const { getDatabase } = await import('../src/database.js');
  const db = getDatabase();
  if (db?.open) db.close();
  fs.rmSync(dir, { recursive: true, force: true });
});
