import express from 'express';
import cors from 'cors';
import { isDbAvailable } from './database.js';
import { errorMiddleware } from './logging/index.js';
import recipesRouter from './routes/recipes.js';
import ingredientsRouter from './routes/ingredients.js';
import tagsRouter from './routes/tags.js';
import unitsRouter from './routes/units.js';
import groceryRouter from './routes/grocery.js';
import mealPlansRouter from './routes/mealPlans.js';
import shareRouter from './routes/share.js';
import imagesRouter from './routes/images.js';
import aiFeaturesRouter from './routes/aiFeatures.js';
import feedbackRouter from './routes/feedback.js';
import importReportsRouter from './routes/importReports.js';
import adminRouter from './routes/admin.js';
import userSettingsRouter from './routes/userSettings.js';

export function createApp() {
  const app = express();

  // Middleware
  app.use(cors());
  // Raised from the 100kb default so bulk recipe imports fit.
  app.use(express.json({ limit: '5mb' }));

  // Health check endpoint
  app.get('/api/health', (req, res) => {
    res.json({
      status: 'ok',
      message: 'Backend is running',
      database: isDbAvailable() ? 'available' : 'unavailable',
    });
  });

  app.use('/api/recipes', recipesRouter);
  app.use('/api/ingredients', ingredientsRouter);
  app.use('/api/tags', tagsRouter);
  app.use('/api/units', unitsRouter);
  app.use('/api/grocery', groceryRouter);
  app.use('/api/meal-plans', mealPlansRouter);
  app.use('/api/share', shareRouter);
  app.use('/api/images', imagesRouter);
  app.use('/api/ai-features', aiFeaturesRouter);
  app.use('/api/feedback', feedbackRouter);
  app.use('/api/import-reports', importReportsRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/user-settings', userSettingsRouter);

  // Reports to Sentry through reportError, so Sentry's own handler is not needed.
  app.use(errorMiddleware);

  return app;
}
