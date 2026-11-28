import { describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AppHeader } from '@/components/AppHeader';
import { renderWithProviders, tr } from '../utils/render';
import { navigation, router } from '../utils/nextMocks';

function navs() {
  // jsdom matches the md breakpoint, so the mobile bar is display:none and has no accessible name.
  const all = screen.getAllByRole('navigation', { hidden: true });
  all.forEach((nav) => expect(nav).toHaveAttribute('aria-label', tr('nav.label')));
  return all;
}

describe('AppHeader', () => {
  it('renders the title, status, actions and both navigation bars', () => {
    renderWithProviders(
      <AppHeader title="My page" status={<span>status</span>} actions={<button>act</button>} />
    );
    expect(screen.getByText('My page')).toBeInTheDocument();
    expect(screen.getByText('status')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'act' })).toBeInTheDocument();
    expect(navs()).toHaveLength(2);
    expect(screen.queryByRole('button', { name: tr('nav.back') })).not.toBeInTheDocument();
  });

  it('marks the tab matching the current route, including nested paths', () => {
    navigation.pathname = '/recipes/42/edit';
    renderWithProviders(<AppHeader title="t" />);
    const desktop = within(navs()[0]);
    expect(desktop.getByRole('button', { name: tr('nav.recipes') })).toHaveAttribute('aria-current', 'page');
    expect(desktop.getByRole('button', { name: tr('nav.planner') })).not.toHaveAttribute('aria-current');
  });

  it('does not confuse routes sharing a prefix', () => {
    navigation.pathname = '/plannedx';
    renderWithProviders(<AppHeader title="t" />);
    const desktop = within(navs()[0]);
    expect(desktop.getByRole('button', { name: tr('nav.planned') })).not.toHaveAttribute('aria-current');
  });

  it('navigates from the desktop tabs and the bottom bar', async () => {
    const user = userEvent.setup();
    renderWithProviders(<AppHeader title="t" />);
    await user.click(within(navs()[0]).getByRole('button', { name: tr('nav.grocery') }));
    expect(router.push).toHaveBeenLastCalledWith('/grocery');
    await user.click(within(navs()[1]).getByText(tr('nav.settings')));
    expect(router.push).toHaveBeenLastCalledWith('/settings');
  });

  it('goes back to a route given as a string', async () => {
    renderWithProviders(<AppHeader title="t" back="/recipes" />);
    await userEvent.click(screen.getByRole('button', { name: tr('nav.back') }));
    expect(router.push).toHaveBeenCalledWith('/recipes');
  });

  it('calls a custom back handler with a custom label', async () => {
    const back = vi.fn();
    renderWithProviders(<AppHeader title="t" back={back} backLabel="Close editor" />);
    await userEvent.click(screen.getByRole('button', { name: 'Close editor' }));
    expect(back).toHaveBeenCalledTimes(1);
    expect(router.push).not.toHaveBeenCalled();
  });

  it('hides navigation and the user menu on public pages', () => {
    renderWithProviders(<AppHeader title="t" showNav={false} showUser={false} />);
    expect(screen.queryAllByRole('navigation', { hidden: true })).toHaveLength(0);
    expect(screen.queryByRole('button', { name: tr('common.login') })).not.toBeInTheDocument();
  });
});
