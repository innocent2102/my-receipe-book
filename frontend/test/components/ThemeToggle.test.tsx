import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ThemeToggle } from '@/components/ThemeToggle';
import { renderWithProviders, tr } from '../utils/render';

const themeState = vi.hoisted(() => ({
  theme: 'light' as string | undefined,
  systemTheme: 'light' as string | undefined,
  setTheme: (() => undefined) as (theme: string) => void,
}));

vi.mock('next-themes', () => ({
  useTheme: () => themeState,
}));

describe('ThemeToggle', () => {
  let setTheme: ReturnType<typeof vi.fn<(theme: string) => void>>;

  beforeEach(() => {
    setTheme = vi.fn<(theme: string) => void>();
    themeState.setTheme = setTheme;
  });

  it('switches from light to dark', async () => {
    themeState.theme = 'light';
    renderWithProviders(<ThemeToggle />);
    await userEvent.click(await screen.findByRole('button', { name: tr('theme.toDark') }));
    expect(setTheme).toHaveBeenCalledWith('dark');
  });

  it('switches from dark to light', async () => {
    themeState.theme = 'dark';
    renderWithProviders(<ThemeToggle />);
    await userEvent.click(await screen.findByRole('button', { name: tr('theme.toLight') }));
    expect(setTheme).toHaveBeenCalledWith('light');
  });

  it('follows the system theme when set to system', async () => {
    themeState.theme = 'system';
    themeState.systemTheme = 'dark';
    renderWithProviders(<ThemeToggle />);
    await userEvent.click(await screen.findByRole('button', { name: tr('theme.toLight') }));
    expect(setTheme).toHaveBeenCalledWith('light');
  });
});
