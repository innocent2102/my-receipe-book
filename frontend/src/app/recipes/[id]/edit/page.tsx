'use client';

import {
  Container,
  Typography,
  Box,
  IconButton,
  Paper,
  CircularProgress,
  Alert,
} from '@mui/material';
import { AppHeader } from '../../../../components/AppHeader';
import CloseIcon from '@mui/icons-material/Close';
import { RecipeForm, RecipeFormValues } from '../../../../components/RecipeForm';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useTranslation } from '../../../../i18n/LanguageProvider';
import type { TranslationKey } from '../../../../i18n/translations';
import { useOnline } from '../../../../lib/useOnline';
import { useLocalUserId, useLinkableRecipes, useSignInRequired } from '../../../../lib/useLocalUser';
import { getLocalRecipe, isLocalRecipeId, type LocalRecipe } from '../../../../lib/localDb';
import {
  OfflineError,
  RequestError,
  UnauthorizedError,
  refreshRecipe,
  saveRecipe,
} from '../../../../lib/recipeSync';

export default function EditRecipePage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const recipeId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const { status } = useSession();
  const { t } = useTranslation();
  const online = useOnline();
  const signInRequired = useSignInRequired();
  const userId = useLocalUserId();
  const linkableRecipes = useLinkableRecipes(userId);
  const [initialValues, setInitialValues] = useState<RecipeFormValues | null>(null);
  const [source, setSource] = useState<{ sourceUrl?: string; sourceName?: string }>({});
  const [loading, setLoading] = useState(true);
  // A key is translated when rendered, so a message raised before the language settles stays correct.
  const [error, setError] = useState<{ key: TranslationKey } | { text: string } | null>(null);

  const detailUrl = recipeId ? `/recipes/${encodeURIComponent(recipeId)}` : '/recipes';
  const callbackUrl = `${detailUrl}/edit`;

  useEffect(() => {
    if (signInRequired) {
      router.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
    }
  }, [signInRequired, router, callbackUrl]);

  /**
   * Starts from the freshest copy available: the server's when online (so an
   * edit made on another device is not overwritten unseen), otherwise the one
   * saved on this device, which makes editing work offline.
   */
  const loadRecipe = useCallback(async () => {
    if (!recipeId || !userId) return;
    setLoading(true);
    setError(null);
    try {
      let recipe: LocalRecipe | null = null;
      let serverError: unknown = null;
      if (online && !isLocalRecipeId(recipeId)) {
        try {
          recipe = await refreshRecipe(userId, recipeId);
          if (!recipe) {
            setError({ key: 'detail.notFound' });
            setInitialValues(null);
            return;
          }
        } catch (e) {
          const unreachable =
            e instanceof OfflineError || (e instanceof RequestError && e.status >= 500);
          if (!unreachable) throw e;
          serverError = e;
        }
      }
      recipe ??= await getLocalRecipe(userId, recipeId);
      if (!recipe) {
        if (serverError) throw serverError;
        setError({ key: isLocalRecipeId(recipeId) ? 'detail.notFound' : 'detail.loadError' });
        setInitialValues(null);
        return;
      }
      setInitialValues({
        title: recipe.title,
        description: recipe.description,
        ingredients: (recipe.ingredients ?? []).map(({ name, amount, unit }) => ({
          name,
          amount,
          unit,
        })),
        instructions: recipe.instructions ?? [],
        prepTime: recipe.prepTime,
        cookTime: recipe.cookTime,
        servings: recipe.servings,
        calories: recipe.calories,
        timers: recipe.timers,
        rating: recipe.rating,
        notes: recipe.notes,
        tags: recipe.tags ?? [],
        videoUrl: recipe.videoUrl,
        imageUrl: recipe.imageUrl,
        servedWith: recipe.servedWith,
      });
      setSource({ sourceUrl: recipe.sourceUrl, sourceName: recipe.sourceName });
    } catch (e) {
      if (e instanceof UnauthorizedError) {
        router.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
        return;
      }
      const text = e instanceof RequestError ? e.serverMessage : undefined;
      setError(text ? { text } : { key: 'detail.loadError' });
      setInitialValues(null);
    } finally {
      setLoading(false);
    }
  }, [recipeId, userId, online, router, callbackUrl]);

  useEffect(() => {
    if (userId) {
      void loadRecipe();
    } else if (status === 'unauthenticated') {
      setLoading(false);
    }
    // Reloading on reconnect would throw away what the user is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, status, recipeId]);

  const handleSubmit = async (values: RecipeFormValues) => {
    if (!recipeId || !userId) return;

    try {
      // The form has no source fields; saving must not drop where the recipe was imported from.
      await saveRecipe(userId, { ...values, ...source }, recipeId);
    } catch (e) {
      if (e instanceof UnauthorizedError) {
        router.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
        return;
      }
      if (e instanceof RequestError) {
        throw new Error(e.serverMessage || t('edit.saveFailedStatus', { status: e.status }));
      }
      throw e;
    }

    router.push(detailUrl);
    router.refresh();
  };

  if (signInRequired) {
    return null;
  }

  return (
    <>
      <AppHeader title={t('edit.appBarTitle')} back={detailUrl} />

      <Container maxWidth="md" sx={{ mt: 4, mb: 4 }}>
        {error && (
          <Alert severity="error" sx={{ mb: 3 }}>
            {'key' in error ? t(error.key) : error.text}
          </Alert>
        )}

        {status === 'loading' || loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
            <CircularProgress />
          </Box>
        ) : initialValues ? (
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
                {t('edit.heading')}
              </Typography>
              <IconButton aria-label={t('common.close')} onClick={() => router.push(detailUrl)}>
                <CloseIcon />
              </IconButton>
            </Box>

            <RecipeForm
              initialValues={initialValues}
              linkableRecipes={linkableRecipes.filter((recipe) => recipe.id !== recipeId)}
              submitLabel={t('edit.save')}
              submittingLabel={t('edit.saving')}
              onSubmit={handleSubmit}
              onCancel={() => router.push(detailUrl)}
            />
          </Paper>
        ) : null}
      </Container>
    </>
  );
}
