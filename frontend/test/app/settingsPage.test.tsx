import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SettingsPage from '@/app/settings/page';
import { localeNames } from '@/i18n/translations';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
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

describe('SettingsPage calories', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  function setupSettings(initial = { calorieTracking: false, dailyCalorieLimit: 2000 }) {
    signedIn();
    let current = initial;
    const fetchMock = stubFetch((url, init) => {
      if (url !== '/api/user-settings') return jsonResponse({ success: false }, 404);
      if (init.method === 'PUT') {
        current = { ...current, ...(JSON.parse(init.body as string) as object) };
      }
      return jsonResponse({ success: true, data: current });
    });
    renderWithProviders(<SettingsPage />);
    return { fetchMock, user: userEvent.setup() };
  }

  it('turns calorie tracking on when it was turned off', async () => {
    const { fetchMock, user } = setupSettings();
    const toggle = await screen.findByRole('checkbox', { name: tr('settings.calories.track') });
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(toggle).not.toBeChecked();
    expect(screen.queryByLabelText(tr('settings.calories.limit'))).not.toBeInTheDocument();

    await user.click(toggle);

    expect(await screen.findByText(tr('settings.calories.saved'))).toBeInTheDocument();
    expect(toggle).toBeChecked();
    expect(fetchCalls(fetchMock, 'PUT', '/api/user-settings')[0].body).toEqual({ calorieTracking: true });
    expect(screen.getByLabelText(tr('settings.calories.limit'))).toHaveValue('2000');
  });

  it('validates and saves the daily limit', async () => {
    const { fetchMock, user } = setupSettings({ calorieTracking: true, dailyCalorieLimit: 2000 });
    const limit = await screen.findByLabelText(tr('settings.calories.limit'));
    await waitFor(() => expect(limit).toBeEnabled());
    const save = screen.getByRole('button', { name: tr('settings.calories.save') });

    await user.clear(limit);
    await user.type(limit, '200');
    expect(screen.getByText(tr('settings.calories.limitInvalid', { min: 500, max: 10000 }))).toBeInTheDocument();
    expect(save).toBeDisabled();

    await user.clear(limit);
    await user.type(limit, '1800');
    await user.click(save);

    expect(await screen.findByText(tr('settings.calories.saved'))).toBeInTheDocument();
    expect(fetchCalls(fetchMock, 'PUT', '/api/user-settings')[0].body).toEqual({ dailyCalorieLimit: 1800 });
  });

  it('shows an error when saving fails', async () => {
    signedIn();
    stubFetch((_url, init) =>
      init.method === 'PUT'
        ? jsonResponse({ success: false }, 500)
        : jsonResponse({ success: true, data: { calorieTracking: false, dailyCalorieLimit: 2000 } })
    );
    renderWithProviders(<SettingsPage />);
    const user = userEvent.setup();
    const toggle = await screen.findByRole('checkbox', { name: tr('settings.calories.track') });
    await waitFor(() => expect(toggle).toBeEnabled());
    await user.click(toggle);
    expect(await screen.findByText(tr('settings.calories.error'))).toBeInTheDocument();
    expect(toggle).not.toBeChecked();
  });

  it('cannot be changed when signed out', () => {
    renderWithProviders(<SettingsPage />);
    expect(screen.getByRole('checkbox', { name: tr('settings.calories.track') })).toBeDisabled();
  });
});