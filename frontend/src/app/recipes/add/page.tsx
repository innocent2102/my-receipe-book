'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import {
  Container,
  Paper,
  Typography,
  Box,
  IconButton,
  CircularProgress,
} from '@mui/material';
import { AppHeader } from '../../../components/AppHeader';
import CloseIcon from '@mui/icons-material/Close';
import { RecipeForm, RecipeFormValues } from '../../../components/RecipeForm';
import { takeImportDraft, type ImportedRecipeDraft } from '../../../lib/importDraft';
import { useTranslation } from '../../../i18n/LanguageProvider';
import { useOnline } from '../../../lib/useOnline';
import { useLocalUserId } from '../../../lib/useLocalUser';
import { RequestError, UnauthorizedError, saveRecipe } from '../../../lib/recipeSync';

export default function AddRecipePage() {
  const router = useRouter();
  const { status } = useSession();
  const { t } = useTranslation();
  const online = useOnline();
  const userId = useLocalUserId();
  const [draft, setDraft] = useState<ImportedRecipeDraft | null>(null);
  const [draftLoaded, setDraftLoaded] = useState(false);
  const draftRead = useRef(false);

  // A recipe imported from a website lands here as a draft for review. Reading it
  // clears it, so the guard keeps React's double-run of effects from losing it.
  useEffect(() => {
    if (draftRead.current) return;
    draftRead.current = true;
    setDraft(takeImportDraft());
    setDraftLoaded(true);
  }, []);

  useEffect(() => {
    if (status === 'unauthenticated' && online) {
      router.replace('/login?callbackUrl=/recipes/add');
    }
  }, [status, online, router]);

  /** Saved on the server when online, otherwise on this device and synced later. */
  const handleSubmit = async (values: RecipeFormValues) => {
    if (!userId) throw new Error(t('add.saveFailedGeneric'));

    try {
      await saveRecipe(userId, { ...values, sourceUrl: draft?.sourceUrl });
    } catch (e) {
      if (e instanceof UnauthorizedError) {
        router.replace('/login?callbackUrl=/recipes/add');
        return;
      }
      if (e instanceof RequestError) {
        throw new Error(e.serverMessage || t('add.saveFailedStatus', { status: e.status }));
      }
      throw e;
    }

    router.push('/recipes');
  };

  if (status === 'loading' || !draftLoaded) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', pt: 10 }}>
        <CircularProgress />
      </Box>
    );
  }

  if (status === 'unauthenticated' && online) {
    return null;
  }

  return (
    <>
      <AppHeader title={t('add.appBarTitle')} back={() => router.back()} />

      <Container maxWidth="md" sx={{ mt: 4, mb: 4 }}>
        <Paper elevation={3} sx={{ p: 4 }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 2,
            }}
          >
            <Typography variant="h4" component="h1" gutterBottom>
              {t('add.heading')}
            </Typography>
            <IconButton aria-label={t('common.close')} onClick={() => router.back()}>
              <CloseIcon />
            </IconButton>
          </Box>

          <RecipeForm
            initialValues={draft ?? undefined}
            submitLabel={t('add.save')}
            submittingLabel={t('add.saving')}
            onSubmit={handleSubmit}
            onCancel={() => router.back()}
          />
        </Paper>
      </Container>
    </>
  );
}
