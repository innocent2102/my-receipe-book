import { Router } from 'express';
import type { Database } from 'better-sqlite3';
import { getDatabase, isDbAvailable } from '../database.js';
import { requireRecipeUser } from '../recipeAuth.js';
import { rememberUnits } from '../unitCatalog.js';
import { forgetCatalogEntry, listCatalog, parseCatalogLocale } from '../catalogDefaults.js';
import { reportError } from '../logging/index.js';

const router = Router();

/**
 * Known ingredient units for the current user (autocomplete source). With `locale` the
 * built-in starter units in that language are merged in.
 */
router.get('/', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const query = typeof req.query.q === 'string' ? req.query.q : undefined;
  const locale = parseCatalogLocale(req.query.locale);
  const db = getDatabase() as Database;

  try {
    return res.json({ success: true, data: listCatalog(db, 'units', userId, query, locale) });
  } catch (e) {
    reportError(e, 'Failed to list units');
    return res.status(500).json({ success: false, error: 'Failed to list units' });
  }
});

/** Adds a unit to the user's catalog so it shows up in autocomplete next time. */
router.post('/', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const body = req.body as { name?: unknown };
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) {
    return res.status(400).json({ success: false, error: 'Unit is required' });
  }

  const db = getDatabase() as Database;

  try {
    rememberUnits(db, userId, [name]);
  } catch (e) {
    reportError(e, 'Failed to save unit');
    return res.status(500).json({ success: false, error: 'Failed to save unit' });
  }

  return res.status(201).json({ success: true, data: listCatalog(db, 'units', userId, undefined, parseCatalogLocale(req.query.locale)) });
});

/** Removes a unit from the user's catalog so it stops showing up in autocomplete. */
router.delete('/', (req, res) => {
  if (!isDbAvailable()) {
    return res.status(503).json({ success: false, error: 'Database unavailable' });
  }

  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  const name = typeof req.query.name === 'string' ? req.query.name.trim() : '';
  if (!name) {
    return res.status(400).json({ success: false, error: 'Unit is required' });
  }

  const db = getDatabase() as Database;

  try {
    const removed = forgetCatalogEntry(db, 'units', userId, name);
    if (!removed) {
      return res.status(404).json({ success: false, error: 'Unit not found' });
    }
  } catch (e) {
    reportError(e, 'Failed to remove unit');
    return res.status(500).json({ success: false, error: 'Failed to remove unit' });
  }

  return res.json({ success: true, data: listCatalog(db, 'units', userId, undefined, parseCatalogLocale(req.query.locale)) });
});

export default router;
