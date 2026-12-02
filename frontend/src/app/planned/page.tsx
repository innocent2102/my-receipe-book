'use client';

import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Container,
  IconButton,
  Paper,
  Snackbar,
  Typography,
} from '@mui/material';
import BookmarkRemoveIcon from '@mui/icons-material/BookmarkRemove';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCartOutlined';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { AddToGroceryDialog, groceryCandidates } from '../../components/AddToGroceryDialog';
import { RecipeCards, type RecipeSummary } from '../../components/RecipeCards';
import { OfflineIndicator } from '../../components/OfflineIndicator';
import { AppHeader } from '../../components/AppHeader';
import { useTranslation } from '../../i18n/LanguageProvider';
import { isOnlineNow, useOnline } from '../../lib/useOnline';
import { readLocal, writeLocal } from '../../lib/localDb';
import { useLocalUserId, useSignInRequired } from '../../lib/useLocalUser';

const PLANNED_CACHE_KEY = 'planned.list';

export default function PlannedPage() {
  const router = useRouter();
  const { status } = useSession();
  const { t, tPlural } = useTranslation();
  const online = useOnline();
  const signInRequired = useSignInRequired();
  const userId = useLocalUserId();

  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [usingOfflineCopy, setUsingOfflineCopy] = useState(false);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [groceryTarget, setGroceryTarget] = useState<RecipeSummary | null>(null);
  const [groceryAdded, setGroceryAdded] = useState<number | null>(null);

  useEffect(() => {
    if (signInRequired) {
      router.replace('/login?callbackUrl=%2Fplanned');
    }
  }, [signInRequired, router]);

  /** Local first: show the plan saved on this device, then refresh it from the server. */
  const loadPlanned = useCallback(async () => {
    if (!userId) return;
    setError(null);
    const cached = await readLocal<RecipeSummary[]>(userId, PLANNED_CACHE_KEY);
    if (cached) {
      setRecipes(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }

    // online starts optimistic on the first render, so also ask the browser.
    if (!online || !isOnlineNow()) {
      setUsingOfflineCopy(Boolean(cached));
      if (!cached) setError(t('planned.loadError'));
      setLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/planned', { cache: 'no-store' });
      const json = (await res.json()) as {
        success?: boolean;
        data?: RecipeSummary[];
        error?: string;
      };
      if (res.status === 401) {
        router.replace('/login?callbackUrl=%2Fplanned');
        return;
      }
      if (!res.ok || !json.success || !Array.isArray(json.data)) {
        throw new Error(json.error || t('planned.loadError'));
      }
      setRecipes(json.data);
      await writeLocal(userId, PLANNED_CACHE_KEY, json.data);
      setUsingOfflineCopy(false);
    } catch (e) {
      if (cached) {
        setUsingOfflineCopy(true);
      } else {
        setError(e instanceof Error ? e.message : t('planned.loadError'));
        setRecipes([]);
      }
    } finally {
      setLoading(false);
    }
  }, [userId, online, router, t]);

  useEffect(() => {
    if (userId) {
      void loadPlanned();
    } else if (status === 'unauthenticated') {
      setLoading(false);
    }
  }, [userId, status, loadPlanned]);

  const handleRemove = async (recipeId: string) => {
    setRemovingId(recipeId);
    setError(null);
    try {
      const res = await fetch(`/api/planned?id=${encodeURIComponent(recipeId)}`, {
        method: 'DELETE',
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: RecipeSummary[];
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || t('planned.updateFailed'));
      }
      const next = Array.isArray(json.data) ? json.data : recipes.filter((r) => r.id !== recipeId);
      setRecipes(next);
      if (userId) await writeLocal(userId, PLANNED_CACHE_KEY, next);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('planned.updateFailed'));
    } finally {
      setRemovingId(null);
    }
  };

  if (signInRequired) {
    return null;
  }

  return (
    <>
      <AppHeader title={t('planned.title')} status={<OfflineIndicator online={online} />} />

      <Container maxWidth="lg" sx={{ mt: { xs: 2, sm: 3 }, mb: 4 }}>
        {usingOfflineCopy ? (
          <Alert severity="info" sx={{ mb: 2 }}>
            {t('offline.cachedRecipes')}
          </Alert>
        ) : null}

        {error ? (
          <Alert severity="error" sx={{ mb: 3 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        ) : null}

        {status === 'loading' || loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
            <CircularProgress />
          </Box>
        ) : recipes.length === 0 ? (
          <Paper sx={{ p: { xs: 3, sm: 5 }, textAlign: 'center' }}>
            <Typography variant="h5" gutterBottom>
              {t('planned.empty.title')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              {t('planned.empty.body')}
            </Typography>
            <Button variant="contained" onClick={() => router.push('/recipes')}>
              {t('planned.empty.cta')}
            </Button>
          </Paper>
        ) : (
          <RecipeCards
            recipes={recipes}
            onOpen={(recipe) => router.push(`/recipes/${encodeURIComponent(recipe.id)}`)}
            renderActions={(recipe) => (
              <>
                <IconButton
                  aria-label={t('grocery.addAria', { title: recipe.title })}
                  onClick={() => setGroceryTarget(recipe)}
                  disabled={!groceryCandidates(recipe).length}
                >
                  <ShoppingCartIcon />
                </IconButton>
                <IconButton
                  aria-label={t('planned.removeAria', { title: recipe.title })}
                  onClick={() => handleRemove(recipe.id)}
                  disabled={removingId !== null || !online}
                  color="error"
                >
                  <BookmarkRemoveIcon />
                </IconButton>
              </>
            )}
          />
        )}
      </Container>

      <AddToGroceryDialog
        open={Boolean(groceryTarget)}
        recipeId={groceryTarget?.id}
        ingredients={groceryTarget ? groceryCandidates(groceryTarget) : []}
        onClose={() => setGroceryTarget(null)}
        onAdded={(count) => setGroceryAdded(count)}
      />

      <Snackbar
        open={groceryAdded !== null}
        autoHideDuration={5000}
        onClose={() => setGroceryAdded(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          severity="success"
          onClose={() => setGroceryAdded(null)}
          action={
            <Button color="inherit" size="small" onClick={() => router.push('/grocery')}>
              {t('grocery.viewList')}
            </Button>
          }
        >
          {tPlural('grocery.added', groceryAdded ?? 0, { count: groceryAdded ?? 0 })}
        </Alert>
      </Snackbar>
    </>
  );
}
