import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SettingsPage from '@/app/settings/page';
import { localeNames } from '@/i18n/translations';
import { jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
import { router, signOut, signedIn } from '../utils/nextMocks';

const themeState = vi.hoisted(() => ({
  theme: 'dark' as string | undefined,
  setTheme: (() => undefined) as (theme: string) => void,
}));

vi.mock('next-themes', () => ({ useTheme: () => themeState }));

describe('SettingsPage', () => {
  let setTheme: ReturnType<typeof vi.fn<(theme: string) => void>>;

  beforeEach(() => {
    setTheme = vi.fn<(theme: string) => void>();
    themeState.setTheme = setTheme;
    themeState.theme = 'dark';
  });

  it('shows the active theme and changes it', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />);
    const group = within(screen.getByRole('group', { name: tr('settings.appearance') }));

    expect(group.getByRole('button', { name: tr('settings.theme.dark') })).toHaveAttribute('aria-pressed', 'true');
    await user.click(group.getByRole('button', { name: tr('settings.theme.system') }));
    expect(setTheme).toHaveBeenCalledWith('system');

    // Clicking the already-selected option deselects in MUI; the page must ignore that.
    await user.click(group.getByRole('button', { name: tr('settings.theme.dark') }));
    expect(setTheme).toHaveBeenCalledTimes(1);
  });

  it('chooses the measurement units for ingredient amounts', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />);
    const group = within(screen.getByRole('group', { name: tr('units.system.label') }));

    expect(group.getByRole('button', { name: tr('units.system.original') })).toHaveAttribute('aria-pressed', 'true');
    await user.click(group.getByRole('button', { name: tr('units.system.metric') }));
    expect(group.getByRole('button', { name: tr('units.system.metric') })).toHaveAttribute('aria-pressed', 'true');
    expect(window.localStorage.getItem('recipe-book.measurementSystem')).toBe('metric');
  });

  it('switches the language', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />);
    await user.click(screen.getByRole('button', { name: localeNames.pl }));
    expect(await screen.findByRole('group', { name: tr('settings.language', {}, 'pl') })).toBeInTheDocument();
    expect(window.localStorage.getItem('recipe-book.locale')).toBe('pl');
  });

  it('offers login when signed out and links to the features page', async () => {
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />);
    // The header's user menu also has a login button; the account section's comes last.
    const loginButtons = screen.getAllByRole('button', { name: tr('common.login') });
    await user.click(loginButtons[loginButtons.length - 1]);
    expect(router.push).toHaveBeenCalledWith('/login');

    await user.click(screen.getByRole('button', { name: tr('settings.featuresLink') }));
    expect(router.push).toHaveBeenCalledWith('/features');
  });

  it('shows the account and signs out', async () => {
    signedIn({ id: 'u1', name: 'Grace Hopper', email: 'grace@example.com' });
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />);
    expect(screen.getByText('Grace Hopper')).toBeInTheDocument();
    expect(screen.getByText('grace@example.com')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: tr('common.signOut') }));
    expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/login' });
  });

  it('lets signed-in users send feedback and links admins to the admin panel', async () => {
    signedIn({ id: 'admin-1', name: 'Grace Hopper', email: 'grace@example.com' });
    stubFetch(() => jsonResponse({ success: true, data: { isAdmin: true } }));
    const user = userEvent.setup();
    renderWithProviders(<SettingsPage />);

    await user.click(await screen.findByRole('button', { name: tr('admin.menu') }));
    expect(router.push).toHaveBeenCalledWith('/admin');

    await user.click(screen.getByRole('button', { name: tr('feedback.menu') }));
    expect(await screen.findByRole('dialog', { name: tr('feedback.title') })).toBeInTheDocument();
    vi.unstubAllGlobals();
  });

  it('hides feedback and the admin panel when signed out', () => {
    renderWithProviders(<SettingsPage />);
    expect(screen.queryByRole('button', { name: tr('feedback.menu') })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr('admin.menu') })).not.toBeInTheDocument();
  });
});
