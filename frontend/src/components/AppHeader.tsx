'use client';

import {
  AppBar,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  Button,
  GlobalStyles,
  IconButton,
  Paper,
  Toolbar,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import MenuBookOutlinedIcon from '@mui/icons-material/MenuBookOutlined';
import BookmarksOutlinedIcon from '@mui/icons-material/BookmarksOutlined';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import ShoppingBasketOutlinedIcon from '@mui/icons-material/ShoppingBasketOutlined';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import { usePathname, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { useTranslation } from '../i18n/LanguageProvider';
import type { TranslationKey } from '../i18n/translations';
import { UserMenu } from './UserMenu';

const NAV_HEIGHT = 68;

const navItems: { href: string; label: TranslationKey; icon: ReactNode }[] = [
  { href: '/recipes', label: 'nav.recipes', icon: <MenuBookOutlinedIcon /> },
  { href: '/planned', label: 'nav.planned', icon: <BookmarksOutlinedIcon /> },
  { href: '/planner', label: 'nav.planner', icon: <CalendarMonthOutlinedIcon /> },
  { href: '/grocery', label: 'nav.grocery', icon: <ShoppingBasketOutlinedIcon /> },
  { href: '/settings', label: 'nav.settings', icon: <SettingsOutlinedIcon /> },
];

function activeNavHref(pathname: string | null): string | false {
  if (!pathname) return false;
  const match = navItems.find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`)
  );
  return match ? match.href : false;
}

type AppHeaderProps = {
  title: ReactNode;
  /** Shows a back arrow; a string is a route to go to, a function a custom handler. */
  back?: string | (() => void);
  backLabel?: string;
  /** Small inline status next to the title, e.g. the offline badge. */
  status?: ReactNode;
  /** Page-specific action buttons, shown before the account avatar. */
  actions?: ReactNode;
  /** Main navigation (desktop tabs + mobile bottom bar). Off for public pages. */
  showNav?: boolean;
  showUser?: boolean;
};

/**
 * Sticky frosted header shared by every page. On small screens the main
 * navigation moves to a bottom tab bar within thumb reach.
 */
export function AppHeader({
  title,
  back,
  backLabel,
  status,
  actions,
  showNav = true,
  showUser = true,
}: AppHeaderProps) {
  const router = useRouter();
  const pathname = usePathname();
  const { t } = useTranslation();
  const active = activeNavHref(pathname);

  const handleBack = () => {
    if (typeof back === 'function') back();
    else if (typeof back === 'string') router.push(back);
  };

  return (
    <>
      <AppBar position="sticky">
        <Toolbar sx={{ gap: 1, minHeight: { xs: 64 } }}>
          {back ? (
            <IconButton
              edge="start"
              aria-label={backLabel ?? t('nav.back')}
              onClick={handleBack}
              sx={{ mr: 0.5 }}
            >
              <ArrowBackIcon />
            </IconButton>
          ) : null}
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, minWidth: 0, flexGrow: 1 }}>
            <Typography
              variant="h6"
              component="div"
              noWrap
              sx={{ fontWeight: 800, fontSize: { xs: '1.2rem', sm: '1.3rem' } }}
            >
              {title}
            </Typography>
            {status}
          </Box>

          {showNav ? (
            <Box
              component="nav"
              aria-label={t('nav.label')}
              sx={{ display: { xs: 'none', md: 'flex' }, gap: 0.5, mr: 1 }}
            >
              {navItems.map((item) => {
                const selected = active === item.href;
                return (
                  <Button
                    key={item.href}
                    startIcon={item.icon}
                    onClick={() => router.push(item.href)}
                    aria-current={selected ? 'page' : undefined}
                    sx={{
                      color: selected ? 'primary.main' : 'text.secondary',
                      bgcolor: selected ? 'action.selected' : 'transparent',
                      borderRadius: 9999,
                      px: { md: 1.25, lg: 1.75 },
                      minWidth: 0,
                      '& .MuiButton-startIcon': { mr: { md: 0, lg: 1 }, ml: { md: 0, lg: -0.5 } },
                    }}
                    title={t(item.label)}
                  >
                    <Box component="span" sx={{ display: { md: 'none', lg: 'inline' } }}>
                      {t(item.label)}
                    </Box>
                  </Button>
                );
              })}
            </Box>
          ) : null}

          {actions}
          {showUser ? <UserMenu /> : null}
        </Toolbar>
      </AppBar>
      {showNav ? <AppBottomNav active={active} /> : null}
    </>
  );
}

function AppBottomNav({ active }: { active: string | false }) {
  const router = useRouter();
  const { t } = useTranslation();

  return (
    <>
      <GlobalStyles
        styles={(theme) => ({
          [theme.breakpoints.down('md')]: {
            body: { paddingBottom: `calc(${NAV_HEIGHT}px + env(safe-area-inset-bottom))` },
          },
        })}
      />
      <Paper
        component="nav"
        aria-label={t('nav.label')}
        square
        sx={{
          display: { xs: 'block', md: 'none' },
          position: 'fixed',
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: (theme) => theme.zIndex.appBar,
          border: 0,
          bgcolor: 'transparent',
          pb: 'env(safe-area-inset-bottom)',
        }}
      >
        <BottomNavigation
          showLabels
          value={active}
          onChange={(_event, href: string) => router.push(href)}
        >
          {navItems.map((item) => (
            <BottomNavigationAction
              key={item.href}
              value={item.href}
              label={t(item.label)}
              icon={item.icon}
            />
          ))}
        </BottomNavigation>
      </Paper>
    </>
  );
}

/** Bottom offset (on mobile) that keeps floating buttons above the tab bar. */
export const floatingBottom = {
  xs: `calc(${NAV_HEIGHT + 16}px + env(safe-area-inset-bottom))`,
  md: 24,
};
