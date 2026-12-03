import { Router } from 'express';
import { requireRecipeUser } from '../recipeAuth.js';
import { aiFeatureAccess } from '../aiFeatures.js';

const router = Router();

/** Which AI features the current user can use, so the UI can show or hide AI actions. */
router.get('/', (req, res) => {
  const userId = requireRecipeUser(req, res);
  if (!userId) return;

  return res.json({ success: true, data: aiFeatureAccess(userId) });
});

export default router;
