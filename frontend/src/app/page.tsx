'use client';

import { Box, CircularProgress } from '@mui/material';
import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useSignInRequired } from '@/lib/useLocalUser';

/**
 * No landing page: signed-in users go straight to their recipes, others to
 * login — except offline, where the recipes page works from the device's data.
 */
export default function Home() {
  const { status } = useSession();
  const signInRequired = useSignInRequired();
  const router = useRouter();

  useEffect(() => {
    if (signInRequired) {
      router.replace('/login?callbackUrl=%2Frecipes');
    } else if (status !== 'loading') {
      router.replace('/recipes');
    }
  }, [status, signInRequired, router]);

  return (
    <Box sx={{ display: 'flex', justifyContent: 'center', pt: 10 }}>
      <CircularProgress />
    </Box>
  );
}
