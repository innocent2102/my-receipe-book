'use client';

import {
  Avatar,
  Box,
  Button,
  Container,
  Paper,
  Stack,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import DarkModeIcon from '@mui/icons-material/DarkModeOutlined';
import LightModeIcon from '@mui/icons-material/LightModeOutlined';
import LogoutIcon from '@mui/icons-material/Logout';
import SettingsBrightnessIcon from '@mui/icons-material/SettingsBrightnessOutlined';
import { signOut, useSession } from 'next-auth/react';
import { useTheme } from 'next-themes';
import { useRouter } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { AppHeader } from '../../components/AppHeader';
import { CalorieSettingsSection } from '../../components/CalorieSettingsSection';
import { FeedbackDialog } from '../../components/FeedbackDialog';
import { MeasurementSystemToggle } from '../../components/MeasurementSystemToggle';
import { useIsAdmin } from '../../lib/admin';
import { useTranslation } from '../../i18n/LanguageProvider';
import { locales, localeNames, type Locale } from '../../i18n/translations';

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Box>
      <Typography
        variant="overline"
        color="text.secondary"
        sx={{ display: 'block', mb: 1, fontWeight: 700, letterSpacing: 1.2 }}
      >
        {title}
      </Typography>
      <Paper sx={{ p: { xs: 2, sm: 2.5 } }}>{children}</Paper>
    </Box>
  );
}

/** Appearance, language and account settings; works offline from local state. */
export default function SettingsPage() {
  const router = useRouter();
  const { data: session } = useSession();
  const { t, locale, setLocale } = useTranslation();
  const { theme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const isAdmin = useIsAdmin(Boolean(session?.user));

  useEffect(() => setMounted(true), []);

  return (
    <>
      <AppHeader title={t('settings.title')} />

      <Container maxWidth="sm" sx={{ mt: { xs: 2, sm: 3 }, mb: 4 }}>
        <Stack spacing={3}>
          <Section title={t('settings.appearance')}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              {t('settings.appearanceHelp')}
            </Typography>
            <ToggleButtonGroup
              exclusive
              fullWidth
              color="primary"
              value={mounted ? theme ?? 'system' : null}
              onChange={(_event, value: string | null) => {
                if (value) setTheme(value);
              }}
              aria-label={t('settings.appearance')}
            >
              <ToggleButton value="light" sx={{ gap: 1 }}>
                <LightModeIcon fontSize="small" />
                {t('settings.theme.light')}
              </ToggleButton>
              <ToggleButton value="dark" sx={{ gap: 1 }}>
                <DarkModeIcon fontSize="small" />
                {t('settings.theme.dark')}
              </ToggleButton>
              <ToggleButton value="system" sx={{ gap: 1 }}>
                <SettingsBrightnessIcon fontSize="small" />
                {t('settings.theme.system')}
              </ToggleButton>
            </ToggleButtonGroup>
          </Section>

          <Section title={t('settings.language')}>
            <ToggleButtonGroup
              exclusive
              fullWidth
              color="primary"
              value={locale}
              onChange={(_event, value: Locale | null) => {
                if (value) setLocale(value);
              }}
              aria-label={t('settings.language')}
            >
              {locales.map((item) => (
                <ToggleButton key={item} value={item}>
                  {localeNames[item]}
                </ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Section>

          <Section title={t('units.system.label')}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              {t('settings.unitsHelp')}
            </Typography>
            <MeasurementSystemToggle fullWidth />
          </Section>

          <Section title={t('settings.calories')}>
            <CalorieSettingsSection signedIn={Boolean(session?.user)} />
          </Section>

          <Section title={t('settings.account')}>
            {session?.user ? (
              <Stack direction="row" spacing={2} sx={{ alignItems: 'center' }}>
                <Avatar
                  src={session.user.image || undefined}
                  alt={session.user.name || ''}
                  sx={{ width: 48, height: 48, bgcolor: 'primary.main' }}
                >
                  {session.user.name?.charAt(0).toUpperCase()}
                </Avatar>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography sx={{ fontWeight: 600 }} noWrap>
                    {session.user.name}
                  </Typography>
                  <Typography variant="body2" color="text.secondary" noWrap>
                    {session.user.email}
                  </Typography>
                </Box>
                <Button
                  color="error"
                  startIcon={<LogoutIcon />}
                  onClick={() => signOut({ callbackUrl: '/login' })}
                >
                  {t('common.signOut')}
                </Button>
              </Stack>
            ) : (
              <Button variant="contained" onClick={() => router.push('/login')}>
                {t('common.login')}
              </Button>
            )}
          </Section>

          <Section title={t('settings.about')}>
            <Stack spacing={1}>
              <Button
                fullWidth
                color="inherit"
                endIcon={<ChevronRightIcon />}
                onClick={() => router.push('/features')}
                sx={{ justifyContent: 'space-between', fontWeight: 600 }}
              >
                {t('settings.featuresLink')}
              </Button>
              {session?.user ? (
                <Button
                  fullWidth
                  color="inherit"
                  endIcon={<ChevronRightIcon />}
                  onClick={() => setFeedbackOpen(true)}
                  sx={{ justifyContent: 'space-between', fontWeight: 600 }}
                >
                  {t('feedback.menu')}
                </Button>
              ) : null}
              {isAdmin ? (
                <Button
                  fullWidth
                  color="inherit"
                  endIcon={<ChevronRightIcon />}
                  onClick={() => router.push('/admin')}
                  sx={{ justifyContent: 'space-between', fontWeight: 600 }}
                >
                  {t('admin.menu')}
                </Button>
              ) : null}
            </Stack>
          </Section>
        </Stack>
      </Container>
      <FeedbackDialog open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
    </>
  );
}
