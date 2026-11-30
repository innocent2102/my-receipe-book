const { withSentryConfig } = require('@sentry/nextjs/config');
const defaultRuntimeCaching = require('next-pwa/cache');

/**
 * The session endpoint is excluded from next-pwa's defaults, which means the
 * app bounces to /login as soon as it loses connection. Caching it keeps the
 * user signed in while offline (e.g. standing in a shop with the list open).
 */
const runtimeCaching = [
  {
    urlPattern: /\/api\/auth\/session$/i,
    handler: 'NetworkFirst',
    options: {
      cacheName: 'auth-session',
      networkTimeoutSeconds: 5,
      expiration: { maxEntries: 1, maxAgeSeconds: 60 * 60 * 24 * 30 },
    },
  },
  /**
   * Recipes, the planned list and the meal plan live in the per-user on-device
   * database (src/lib/localDb.ts). A second, URL-keyed copy in the service
   * worker would not be scoped to the user and could serve stale data.
   */
  {
    urlPattern: /\/api\/(recipes|planned|meal-plans)(\/|\?|$)/i,
    handler: 'NetworkOnly',
  },
  ...defaultRuntimeCaching,
];

const withPWA = require('next-pwa')({
  dest: 'public',
  register: true,
  skipWaiting: true,
  disable: process.env.NODE_ENV === 'development',
  runtimeCaching,
});

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  swcMinify: true,
  transpilePackages: ['@my-receipe-book/shared'],
};

module.exports = withSentryConfig(withPWA(nextConfig), {
  org: 'personal-projects-h0',
  project: 'my-recipe-book-frontend',
  // Railway exposes the deployed commit at build time; injected into all runtimes.
  release: { name: process.env.SENTRY_RELEASE || process.env.RAILWAY_GIT_COMMIT_SHA },
  // Source maps are uploaded only when SENTRY_AUTH_TOKEN is set (e.g. in CI).
  authToken: process.env.SENTRY_AUTH_TOKEN,
  widenClientFileUpload: true,
  silent: !process.env.CI,
});

