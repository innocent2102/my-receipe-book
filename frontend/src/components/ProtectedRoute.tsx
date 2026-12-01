'use client';

import { useSession } from 'next-auth/react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { CircularProgress, Box } from '@mui/material';
import { useSignInRequired } from '@/lib/useLocalUser';

export function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { status } = useSession();
  const signInRequired = useSignInRequired();
  const router = useRouter();

  useEffect(() => {
    if (signInRequired) {
      router.push('/login');
    }
  }, [signInRequired, router]);

  if (status === 'loading') {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: '100vh',
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (signInRequired) {
    return null;
  }

  return <>{children}</>;
}

