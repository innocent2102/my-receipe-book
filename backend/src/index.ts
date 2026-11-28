import { initDatabase } from './database.js';
import { createApp } from './app.js';

const PORT = process.env.PORT || 3001;

async function bootstrap() {
  const dbInitialized = await initDatabase();
  const app = createApp();

  app.listen(PORT, () => {
    console.log(`🚀 Backend server running on http://localhost:${PORT}`);
    if (!dbInitialized) {
      console.log('⚠️  Running without database - API endpoints will have limited functionality');
    }
    if (process.env.NODE_ENV === 'production' && !process.env.RECIPES_PROXY_SECRET?.trim()) {
      console.warn(
      '⚠️  RECIPES_PROXY_SECRET is not set — recipe APIs can be impersonated. Set it in production.');
    }
  });
}

bootstrap();