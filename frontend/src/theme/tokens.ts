/**
 * Design tokens from the Google Stitch project "Cookbook Mobile UI Redesign":
 * "Warm Culinary Nocturne" (dark) and "Daylight Gourmet" (light).
 */
export type PaletteTokens = {
  primary: string;
  primaryStrong: string;
  onPrimary: string;
  secondary: string;
  tertiary: string;
  error: string;
  background: string;
  surface: string;
  surfaceLow: string;
  surfaceHigh: string;
  surfaceHighest: string;
  textPrimary: string;
  textSecondary: string;
  textDisabled: string;
  border: string;
  divider: string;
};

export const nocturne: PaletteTokens = {
  primary: '#ff5e3a',
  primaryStrong: '#ff5e3a',
  onPrimary: '#ffffff',
  secondary: '#10b981',
  tertiary: '#f59e0b',
  error: '#ffb4ab',
  background: '#121417',
  surface: '#1a1d21',
  surfaceLow: '#16191c',
  surfaceHigh: '#24282f',
  surfaceHighest: '#323539',
  textPrimary: '#f9fafb',
  textSecondary: '#9ca3af',
  textDisabled: '#4b5563',
  border: 'rgba(255, 255, 255, 0.06)',
  divider: 'rgba(255, 255, 255, 0.08)',
};

export const daylight: PaletteTokens = {
  primary: '#aa3000',
  primaryStrong: '#d04411',
  onPrimary: '#ffffff',
  secondary: '#1b6d24',
  tertiary: '#b15f00',
  error: '#ba1a1a',
  background: '#fdf8f6',
  surface: '#ffffff',
  surfaceLow: '#f7f3f0',
  surfaceHigh: '#f1edeb',
  surfaceHighest: '#e6e2df',
  textPrimary: '#1c1b1a',
  textSecondary: '#5a4139',
  textDisabled: '#a8968f',
  border: 'rgba(90, 65, 57, 0.10)',
  divider: 'rgba(90, 65, 57, 0.12)',
};
