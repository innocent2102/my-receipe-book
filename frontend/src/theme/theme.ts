'use client';

import { alpha, createTheme, type Theme } from '@mui/material/styles';
import { daylight, nocturne, type PaletteTokens } from './tokens';

const headlineFont = 'var(--font-headline), "Plus Jakarta Sans", "Segoe UI", Roboto, sans-serif';
const bodyFont = 'var(--font-body), Inter, "Segoe UI", Roboto, sans-serif';

declare module '@mui/material/styles' {
  interface TypeBackground {
    elevated: string;
    subtle: string;
  }
}

function createAppTheme(mode: 'light' | 'dark', c: PaletteTokens): Theme {
  const isDark = mode === 'dark';
  const ambientShadow = isDark
    ? '0 10px 24px -4px rgba(0, 0, 0, 0.5), 0 2px 6px -1px rgba(0, 0, 0, 0.3)'
    : '0 8px 24px -6px rgba(90, 65, 57, 0.18), 0 2px 6px -1px rgba(90, 65, 57, 0.08)';
  const warmGlow = `0 12px 28px -4px ${alpha(c.primaryStrong, 0.35)}`;

  return createTheme({
    palette: {
      mode,
      primary: { main: c.primaryStrong, contrastText: c.onPrimary },
      secondary: { main: c.secondary, contrastText: '#ffffff' },
      warning: { main: c.tertiary },
      success: { main: c.secondary },
      error: { main: isDark ? '#ff6b5e' : c.error },
      background: {
        default: c.background,
        paper: c.surface,
        elevated: c.surfaceHigh,
        subtle: c.surfaceLow,
      },
      text: {
        primary: c.textPrimary,
        secondary: c.textSecondary,
        disabled: c.textDisabled,
      },
      divider: c.divider,
      action: {
        hover: alpha(c.textPrimary, isDark ? 0.06 : 0.05),
        selected: alpha(c.primaryStrong, 0.14),
      },
    },
    shape: { borderRadius: 8 },
    typography: {
      fontFamily: bodyFont,
      h1: { fontFamily: headlineFont, fontWeight: 800 },
      h2: { fontFamily: headlineFont, fontWeight: 800 },
      h3: { fontFamily: headlineFont, fontWeight: 800 },
      h4: { fontFamily: headlineFont, fontWeight: 800, fontSize: '1.75rem', lineHeight: 1.3 },
      h5: { fontFamily: headlineFont, fontWeight: 700, fontSize: '1.375rem', lineHeight: 1.3 },
      h6: { fontFamily: headlineFont, fontWeight: 700, fontSize: '1.125rem', lineHeight: 1.35 },
      subtitle1: { fontFamily: headlineFont, fontWeight: 700 },
      subtitle2: { fontFamily: headlineFont, fontWeight: 600 },
      button: { fontFamily: headlineFont, fontWeight: 700, textTransform: 'none' },
      overline: { fontFamily: headlineFont, fontWeight: 700, letterSpacing: '0.08em' },
      caption: { lineHeight: 1.5 },
    },
    components: {
      MuiCssBaseline: {
        styleOverrides: {
          body: {
            backgroundColor: c.background,
            WebkitFontSmoothing: 'antialiased',
          },
          '::selection': { backgroundColor: alpha(c.primaryStrong, 0.3) },
        },
      },
      MuiAppBar: {
        defaultProps: { elevation: 0, color: 'inherit' },
        styleOverrides: {
          root: {
            backgroundColor: alpha(c.background, 0.85),
            backdropFilter: 'blur(16px)',
            color: c.textPrimary,
            border: 0,
            borderBottom: `1px solid ${c.divider}`,
            backgroundImage: 'none',
          },
        },
      },
      MuiPaper: {
        defaultProps: { elevation: 0 },
        styleOverrides: {
          root: { backgroundImage: 'none', border: `1px solid ${c.border}` },
          rounded: { borderRadius: 16 },
        },
      },
      MuiCard: {
        defaultProps: { elevation: 0 },
        styleOverrides: {
          root: {
            borderRadius: 16,
            border: `1px solid ${c.border}`,
            backgroundColor: c.surface,
          },
        },
      },
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: {
          root: { borderRadius: 12, minHeight: 40, paddingInline: 16 },
          sizeSmall: { minHeight: 32, borderRadius: 10 },
          sizeLarge: { minHeight: 52, borderRadius: 14, fontSize: '1rem' },
          containedPrimary: {
            boxShadow: warmGlow,
            '&:hover': { boxShadow: warmGlow },
          },
          outlined: {
            borderColor: c.divider,
            backgroundColor: c.surfaceHigh,
            color: c.textPrimary,
            '&:hover': { borderColor: alpha(c.primaryStrong, 0.5), backgroundColor: c.surfaceHigh },
          },
        },
      },
      MuiFab: {
        styleOverrides: {
          root: { boxShadow: warmGlow, textTransform: 'none' },
          extended: { borderRadius: 9999, paddingInline: 24, height: 56, gap: 8 },
        },
      },
      MuiIconButton: {
        styleOverrides: {
          root: {
            '&.Mui-disabled': { color: c.textDisabled },
          },
        },
      },
      MuiChip: {
        styleOverrides: {
          root: {
            borderRadius: 9999,
            fontFamily: headlineFont,
            fontWeight: 600,
            backgroundColor: c.surfaceHigh,
          },
          sizeSmall: { fontSize: '0.72rem', height: 24 },
          outlined: { borderColor: c.divider, backgroundColor: 'transparent' },
          colorPrimary: {
            backgroundColor: alpha(c.primaryStrong, 0.14),
            color: isDark ? '#ffb4a3' : c.primary,
          },
          colorSecondary: {
            backgroundColor: alpha(c.secondary, 0.14),
            color: isDark ? '#4edea3' : c.secondary,
          },
          colorWarning: {
            backgroundColor: alpha(c.tertiary, 0.14),
            color: isDark ? '#ffb95f' : c.tertiary,
          },
        },
      },
      MuiOutlinedInput: {
        styleOverrides: {
          root: {
            borderRadius: 12,
            backgroundColor: c.surfaceLow,
            '& .MuiOutlinedInput-notchedOutline': { borderColor: c.divider },
            '&:hover .MuiOutlinedInput-notchedOutline': { borderColor: alpha(c.textPrimary, 0.25) },
          },
        },
      },
      MuiDialog: {
        styleOverrides: {
          paper: { borderRadius: 20, backgroundColor: c.surface, boxShadow: ambientShadow },
        },
      },
      MuiBackdrop: {
        styleOverrides: {
          root: {
            '&:not(.MuiBackdrop-invisible)': {
              backgroundColor: isDark ? 'rgba(11, 12, 14, 0.7)' : 'rgba(28, 27, 26, 0.4)',
              backdropFilter: 'blur(8px)',
            },
          },
        },
      },
      MuiMenu: {
        styleOverrides: {
          paper: {
            borderRadius: 14,
            backgroundColor: c.surfaceHigh,
            border: `1px solid ${c.divider}`,
            boxShadow: ambientShadow,
          },
        },
      },
      MuiAlert: {
        styleOverrides: { root: { borderRadius: 14 } },
      },
      MuiCheckbox: {
        styleOverrides: {
          root: { '&.Mui-checked': { color: c.secondary } },
        },
      },
      MuiTooltip: {
        styleOverrides: {
          tooltip: { backgroundColor: c.surfaceHighest, color: c.textPrimary, borderRadius: 8 },
        },
      },
      MuiBottomNavigation: {
        styleOverrides: {
          root: {
            height: 68,
            backgroundColor: alpha(c.background, 0.85),
            backdropFilter: 'blur(16px)',
            borderTop: `1px solid ${c.divider}`,
          },
        },
      },
      MuiBottomNavigationAction: {
        styleOverrides: {
          root: {
            color: c.textSecondary,
            minWidth: 0,
            paddingInline: 4,
            '&.Mui-selected': { color: c.primaryStrong },
          },
          label: {
            fontFamily: headlineFont,
            fontWeight: 600,
            fontSize: '0.68rem',
            marginTop: 4,
            '&.Mui-selected': { fontSize: '0.68rem' },
          },
        },
      },
      MuiListItemButton: {
        styleOverrides: { root: { borderRadius: 12 } },
      },
      MuiSnackbar: {
        styleOverrides: {
          // Keep toasts above the mobile bottom tab bar.
          anchorOriginBottomCenter: ({ theme }) => ({
            [theme.breakpoints.down('md')]: {
              bottom: 'calc(84px + env(safe-area-inset-bottom))',
            },
          }),
        },
      },
    },
  });
}

export const darkTheme = createAppTheme('dark', nocturne);
export const lightTheme = createAppTheme('light', daylight);
