'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from 'next-auth/react';
import {
  Alert,
  Button,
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
import {
  describeMissingFields,
  takeImport,
  type ImportInfo,
  type ImportedRecipeDraft,
} from '../../../lib/importDraft';
import { useCalorieSettings } from '../../../lib/calories';
import { ImportReportDialog } from '../../../components/ImportReportDialog';
import { useTranslation } from '../../../i18n/LanguageProvider';
import { useLocalUserId, useLinkableRecipes, useSignInRequired } from '../../../lib/useLocalUser';
import { RequestError, UnauthorizedError, saveRecipe } from '../../../lib/recipeSync';

export default function AddRecipePage() {
  const router = useRouter();
  const { status } = useSession();
  const { t } = useTranslation();
  const signInRequired = useSignInRequired();
  const userId = useLocalUserId();
  const linkableRecipes = useLinkableRecipes(userId);
  const [draft, setDraft] = useState<ImportedRecipeDraft | null>(null);
  const [importInfo, setImportInfo] = useState<ImportInfo | null>(null);
  const { settings: calorieSettings } = useCalorieSettings();
  const [draftLoaded, setDraftLoaded] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const draftRead = useRef(false);

  // A recipe imported from a website lands here as a draft for review. Reading it
  // clears it, so the guard keeps React's double-run of effects from losing it.
  useEffect(() => {
    if (draftRead.current) return;
    draftRead.current = true;
    const imported = takeImport();
    setDraft(imported?.draft ?? null);
    setImportInfo(imported?.info ?? null);
    setDraftLoaded(true);
  }, []);

  useEffect(() => {
    if (signInRequired) {
      router.replace('/login?callbackUrl=/recipes/add');
    }
  }, [signInRequired, router]);

  /** Saved on the server when online, otherwise on this device and synced later. */
  const handleSubmit = async (values: RecipeFormValues) => {
    if (!userId) throw new Error(t('add.saveFailedGeneric'));

    try {
      await saveRecipe(userId, { ...values, sourceUrl: draft?.sourceUrl, sourceName: draft?.sourceName });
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

  if (signInRequired) {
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

          {draft ? (
            <Alert
              severity="info"
              sx={{ mb: 3 }}
              action={
                <Button color="inherit" size="small" onClick={() => setReportOpen(true)}>
                  {t('importReport.button')}
                </Button>
              }
            >
              {t('importReport.notice')}
            </Alert>
          ) : null}

          {draft && importInfo?.missing?.length ? (
            <Alert severity="warning" sx={{ mb: 3 }}>
              {t('add.importMissing', { fields: describeMissingFields(importInfo.missing, t) })}
            </Alert>
          ) : null}

          {draft && draft.calories == null && calorieSettings.calorieTracking ? (
            <Alert severity="info" sx={{ mb: 3 }}>
              {t('add.importCaloriesHint')}
            </Alert>
          ) : null}

          <RecipeForm
            initialValues={draft ?? undefined}
            linkableRecipes={linkableRecipes}
            submitLabel={t('add.save')}
            submittingLabel={t('add.saving')}
            onSubmit={handleSubmit}
            onCancel={() => router.back()}
          />
        </Paper>
      </Container>
      {draft ? (
        <ImportReportDialog
          open={reportOpen}
          onClose={() => setReportOpen(false)}
          details={{
            method: importInfo?.method ?? (draft.sourceUrl ? 'url' : 'photo'),
            sourceUrl: draft.sourceUrl,
            aiUsed: importInfo?.aiUsed ?? false,
            draft,
          }}
        />
      ) : null}
    </>
  );
}
