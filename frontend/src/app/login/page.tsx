'use client';

import { 
  Container, 
  Box, 
  Paper, 
  Typography, 
  Button, 
  Alert,
  alpha,
} from '@mui/material';
import { AppHeader } from '../../components/AppHeader';
import GoogleIcon from '@mui/icons-material/Google';
import RestaurantMenuIcon from '@mui/icons-material/RestaurantMenu';
import { signIn, getSession, getProviders } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { ClientSafeProvider } from 'next-auth/react';
import { ThemeToggle } from '../../components/ThemeToggle';
import { LanguageToggle } from '../../components/LanguageToggle';
import { useTranslation } from '../../i18n/LanguageProvider';
import { safeCallbackUrl } from '../../lib/shareTarget';

export default function LoginPage() {
  const router = useRouter();
  const { t } = useTranslation();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [providers, setProviders] = useState<Record<
    string,
    ClientSafeProvider
  > | null>(null);

  useEffect(() => {
    getProviders().then(setProviders);
  }, []);

  useEffect(() => {
    // Check if user is already logged in
    getSession().then((session) => {
      if (session) {
        router.push(safeCallbackUrl(window.location.search));
      }
    });
  }, [router]);

  const handleGoogleSignIn = async () => {
    setIsLoading(true);
    setError(null);
    // Return to where the user came from, e.g. a recipe link shared to the app.
    const callbackUrl = safeCallbackUrl(window.location.search);

    try {
      const result = await signIn('google', {
        callbackUrl,
        redirect: false,
      });

      if (result?.error) {
        setError(
          result.error === 'OAuthSignin' || result.error === 'Configuration'
            ? t('login.errorNotConfigured')
            : t('login.errorGeneric')
        );
        setIsLoading(false);
      } else if (result?.ok) {
        router.push(callbackUrl);
        router.refresh();
      }
    } catch {
      setError(t('login.errorDuringSignIn'));
      setIsLoading(false);
    }
  };

  return (
    <>
      <AppHeader
        title={t('common.appName')}
        showNav={false}
        showUser={false}
        actions={
          <>
            <LanguageToggle />
            <ThemeToggle />
          </>
        }
      />
      <Container maxWidth="sm">
        <Box
          sx={{
            marginTop: { xs: 4, sm: 8 },
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
          }}
        >
          <Paper
            sx={{
              padding: { xs: 3, sm: 5 },
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              width: '100%',
              borderRadius: 5,
            }}
          >
            <Box
              sx={{
                width: 72,
                height: 72,
                borderRadius: 4,
                display: 'grid',
                placeItems: 'center',
                mb: 2,
                bgcolor: (theme) => alpha(theme.palette.primary.main, 0.15),
                color: 'primary.main',
              }}
            >
              <RestaurantMenuIcon sx={{ fontSize: 40 }} />
            </Box>
            <Typography
              component="h1"
              variant="h4"
              gutterBottom
              sx={{ fontWeight: 800, letterSpacing: '-0.02em', textAlign: 'center' }}
            >
              {t('login.title')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3, textAlign: 'center' }}>
              {t('login.subtitle')}
            </Typography>

            {error && (
              <Alert severity="error" sx={{ width: '100%', mb: 2 }}>
                {error}
              </Alert>
            )}

            {providers && !providers.google && (
              <Alert severity="info" sx={{ width: '100%', mb: 2 }}>
                {t('login.notConfigured')}
              </Alert>
            )}

            <Button
              variant="contained"
              fullWidth
              size="large"
              startIcon={<GoogleIcon />}
              onClick={handleGoogleSignIn}
              disabled={isLoading || !providers?.google}
              sx={{ mt: 2, mb: 2, py: 1.5 }}
            >
              {isLoading ? t('login.signingIn') : t('login.signInWithGoogle')}
            </Button>

            <Typography variant="caption" color="text.secondary" sx={{ mt: 2, textAlign: 'center' }}>
              {t('login.terms')}
            </Typography>

            <Button
              variant="text"
              size="small"
              onClick={() => router.push('/features')}
              sx={{ mt: 1 }}
            >
              {t('features.menu')}
            </Button>
          </Paper>
        </Box>
      </Container>
    </>
  );
}

