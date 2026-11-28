import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
      '@shared': path.resolve(__dirname, '../shared/src'),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.{ts,tsx}', 'test/**/*.test.{ts,tsx}'],
    setupFiles: ['test/setup.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      // Framework/Sentry glue that only runs inside the Next.js runtime.
      exclude: [
        'src/**/*.d.ts',
        'src/instrumentation.ts',
        'src/instrumentation-client.ts',
        'src/sentry.*.config.ts',
        'src/app/api/auth/\\[...nextauth\\]/route.ts',
      ],
    },
  },
});