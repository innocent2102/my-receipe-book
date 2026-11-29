import * as Sentry from '@sentry/node';

// Loaded with `node --import` before the app so Express gets auto-instrumented.
try {
  process.loadEnvFile('.env');
} catch {
  // No .env file — rely on the real environment.
}

Sentry.init({
  dsn: process.env.SENTRY_DSN,
  environment: process.env.NODE_ENV ?? 'development',
  release: process.env.SENTRY_RELEASE ?? process.env.RAILWAY_GIT_COMMIT_SHA,
  // Every trace locally, 10% in production.
  tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0,
  // Pino entries become searchable Sentry Logs; errors are captured by reportError.
  integrations: [Sentry.pinoIntegration({ log: { levels: ['info', 'warn', 'error', 'fatal'] } })],
});