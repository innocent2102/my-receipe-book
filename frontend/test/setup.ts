import '@testing-library/jest-dom/vitest';
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup } from '@testing-library/react';
import { afterEach, vi } from 'vitest';
import { resetNextMocks } from './utils/nextMocks';
import { closeLocalDbs } from '@/lib/localDb';

vi.mock('next/navigation', async () => {
  const mocks = await import('./utils/nextMocks');
  return {
    useRouter: () => mocks.router,
    usePathname: () => mocks.navigation.pathname,
    useSearchParams: () => mocks.navigation.searchParams,
    useParams: () => mocks.navigation.params,
    useServerInsertedHTML: vi.fn(),
    redirect: vi.fn(),
    notFound: vi.fn(),
  };
});

vi.mock('next-auth/react', async () => {
  const mocks = await import('./utils/nextMocks');
  return {
    useSession: () => mocks.sessionState,
    signIn: mocks.signIn,
    signOut: mocks.signOut,
    getSession: mocks.getSession,
    getProviders: mocks.getProviders,
    SessionProvider: ({ children }: { children: unknown }) => children,
  };
});

afterEach(async () => {
  cleanup();
  resetNextMocks();
  if (typeof window !== 'undefined') {
    window.localStorage.clear();
    window.sessionStorage.clear();
  }
  // Every test starts with an empty on-device database.
  await closeLocalDbs();
  globalThis.indexedDB = new IDBFactory();
});
