import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { useTheme } from '@mui/material/styles';
import { ThemeProvider } from '@/components/ThemeProvider';

const themeState = vi.hoisted(() => ({
  theme: 'light' as string | undefined,
  systemTheme: 'light' as string | undefined,
}));

vi.mock('next-themes', () => ({ useTheme: () => themeState }));

function Mode() {
  return <p>mode: {useTheme().palette.mode}</p>;
}

describe('ThemeProvider', () => {
  beforeEach(() => {
    themeState.theme = 'light';
    themeState.systemTheme = 'light';
  });

  it.each([
    ['light', 'dark', 'light'],
    ['dark', 'light', 'dark'],
    ['system', 'dark', 'dark'],
    ['system', 'light', 'light'],
  ])('theme %s with system %s uses the %s palette', async (theme, systemTheme, expected) => {
    themeState.theme = theme;
    themeState.systemTheme = systemTheme;
    render(
      <ThemeProvider>
        <Mode />
      </ThemeProvider>
    );
    await waitFor(() => expect(screen.getByText(`mode: ${expected}`)).toBeInTheDocument());
  });
});
