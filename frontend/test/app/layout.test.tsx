import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { useTheme } from '@mui/material/styles';
import type { ReactElement } from 'react';
import RootLayout from '@/app/layout';
import Home from '@/app/page';
import { Providers } from '@/providers/Providers';
import { useTranslation } from '@/i18n/LanguageProvider';
import { renderWithProviders } from '../utils/render';
import { router, sessionState, signedIn } from '../utils/nextMocks';

vi.mock('next/font/google', () => ({
  Inter: () => ({ variable: 'font-body' }),
  Plus_Jakarta_Sans: () => ({ variable: 'font-headline' }),
}));

describe('RootLayout', () => {
  it('sets the language, font variables and wraps children in the providers', () => {
    const html = RootLayout({ children: <p>child</p> }) as ReactElement<{
      lang: string;
      className: string;
      children: ReactElement<{ children: ReactElement<{ children: ReactElement }> }>;
    }>;

    expect(html.type).toBe('html');
    expect(html.props.lang).toBe('pl');
    expect(html.props.className).toBe('font-headline font-body');
    const providers = html.props.children.props.children;
    expect(providers.type).toBe(Providers);
  });
});

describe('Home', () => {
  it('waits for the session with a spinner', () => {
    sessionState.status = 'loading';
    renderWithProviders(<Home />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('sends signed-in users to their recipes', () => {
    signedIn();
    renderWithProviders(<Home />);
    expect(router.replace).toHaveBeenCalledWith('/recipes');
  });

  it('sends everyone else to login', () => {
    renderWithProviders(<Home />);
    expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=%2Frecipes');
  });

  it('opens the recipes from this device instead of login when offline', () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    renderWithProviders(<Home />);
    expect(router.replace).toHaveBeenCalledWith('/recipes');
    expect(router.replace).not.toHaveBeenCalledWith(expect.stringContaining('/login'));
    vi.restoreAllMocks();
  });
});

describe('Providers', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query.includes('dark'),
        media: query,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        onchange: null,
        dispatchEvent: vi.fn(),
      }))
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function Probe() {
    const { t } = useTranslation();
    return (
      <p>
        {t('common.appName')} / {useTheme().palette.mode}
      </p>
    );
  }

  it('provides translations and the MUI theme following the system preference', async () => {
    render(
      <Providers>
        <Probe />
      </Providers>
    );
    await waitFor(() => expect(screen.getByText(/\/ dark$/)).toBeInTheDocument());
  });
});
