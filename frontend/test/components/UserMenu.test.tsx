import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UserMenu } from '@/components/UserMenu';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
import { router, signOut, signedIn } from '../utils/nextMocks';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('UserMenu', () => {
  it('offers a login button when signed out', async () => {
    renderWithProviders(<UserMenu />);
    await userEvent.click(await screen.findByRole('button', { name: tr('common.login') }));
    expect(router.push).toHaveBeenCalledWith('/login');
  });

  describe('signed in', () => {
    async function openMenu() {
      signedIn({ id: 'u1', name: 'ada Lovelace', email: 'ada@example.com' });
      const user = userEvent.setup();
      renderWithProviders(<UserMenu />);
      const avatarButton = screen.getByRole('button', { name: 'A' });
      await user.click(avatarButton);
      return user;
    }

    it('shows the initial, name and email', async () => {
      await openMenu();
      expect(screen.getByText('ada Lovelace')).toBeInTheDocument();
      expect(screen.getByText('ada@example.com')).toBeInTheDocument();
    });

    it.each([
      ['settings.title', '/settings'],
      ['features.menu', '/features'],
    ] as const)('%s navigates to %s', async (key, href) => {
      const user = await openMenu();
      await user.click(screen.getByRole('menuitem', { name: tr(key) }));
      expect(router.push).toHaveBeenCalledWith(href);
    });

    it('signs out back to the login page', async () => {
      const user = await openMenu();
      await user.click(screen.getByRole('menuitem', { name: tr('common.signOut') }));
      expect(signOut).toHaveBeenCalledWith({ callbackUrl: '/login' });
    });

    it('opens the feedback dialog', async () => {
      const user = await openMenu();
      await user.click(screen.getByRole('menuitem', { name: tr('feedback.menu') }));
      expect(await screen.findByRole('dialog', { name: tr('feedback.title') })).toBeInTheDocument();
    });

    it('shows the admin panel entry only to admins, asking once per tab', async () => {
      const fetchMock = stubFetch(() => jsonResponse({ success: true, data: { isAdmin: true } }));
      const user = await openMenu();

      await user.click(await screen.findByRole('menuitem', { name: tr('admin.menu') }));
      expect(router.push).toHaveBeenCalledWith('/admin');

      await user.click(screen.getByRole('button', { name: 'A' }));
      expect(await screen.findByRole('menuitem', { name: tr('admin.menu') })).toBeInTheDocument();
      expect(fetchCalls(fetchMock, 'GET', '/api/admin/me')).toHaveLength(1);
    });

    it('hides the admin panel entry from other users', async () => {
      const fetchMock = stubFetch(() => jsonResponse({ success: true, data: { isAdmin: false } }));
      await openMenu();

      await waitFor(() => expect(fetchCalls(fetchMock, 'GET', '/api/admin/me')).toHaveLength(1));
      expect(screen.queryByRole('menuitem', { name: tr('admin.menu') })).not.toBeInTheDocument();
    });
  });
});
