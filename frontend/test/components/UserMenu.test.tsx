import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { UserMenu } from '@/components/UserMenu';
import { renderWithProviders, tr } from '../utils/render';
import { router, signOut, signedIn } from '../utils/nextMocks';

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
  });
});
