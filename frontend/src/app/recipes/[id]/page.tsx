'use client';

import {
  Container,
  Box,
  Button,
  CircularProgress,
  Alert,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Snackbar,
  Stack,
  Tooltip,
} from '@mui/material';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonthOutlined';
import DownloadIcon from '@mui/icons-material/Download';
import EditIcon from '@mui/icons-material/Edit';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCartOutlined';
import ShareIcon from '@mui/icons-material/Share';
import { AddToGroceryDialog } from '../../../components/AddToGroceryDialog';
import { RecipeView } from '../../../components/RecipeView';
import { ShareRecipeDialog } from '../../../components/ShareRecipeDialog';
import { PlanRecipeDialog } from '../../../components/PlanRecipeDialog';
import { AppHeader } from '../../../components/AppHeader';
import { isoDate } from '../../../lib/week';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { downloadRecipeExport, slugify } from '../../../lib/recipeExport';
import { useTranslation } from '../../../i18n/LanguageProvider';
import { OfflineIndicator } from '../../../components/OfflineIndicator';
import { useOnline } from '../../../lib/useOnline';
import { readOffline, writeOffline } from '../../../lib/offlineStore';

const DETAIL_CACHE_PREFIX = 'recipes.detail.';

type Ingredient = {
  id: string;
  name: string;
  amount: number;
  unit: string;
};

type RecipeDetail = {
  id: string;
  title: string;
  description?: string;
  ingredients?: Ingredient[];
  instructions?: string[];
  prepTime?: number;
  cookTime?: number;
  servings?: number;
  tags?: string[];
  videoUrl?: string;
  imageUrl?: string;
  sourceUrl?: string;
};

export default function RecipeDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const recipeId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const { status } = useSession();
  const { t, tPlural } = useTranslation();
  const online = useOnline();
  const [recipe, setRecipe] = useState<RecipeDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [groceryOpen, setGroceryOpen] = useState(false);
  const [groceryAdded, setGroceryAdded] = useState<number | null>(null);
  const [usingOfflineCopy, setUsingOfflineCopy] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const [planOpen, setPlanOpen] = useState(false);
  const [planNotice, setPlanNotice] = useState<string | null>(null);

  const callbackUrl = recipeId ? `/recipes/${encodeURIComponent(recipeId)}` : '/recipes';

  useEffect(() => {
    if (status === 'unauthenticated' && online) {
      router.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
    }
  }, [status, online, router, callbackUrl]);

  const loadRecipe = useCallback(async () => {
    if (!recipeId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/recipes?id=${encodeURIComponent(recipeId)}`);
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: RecipeDetail;
        error?: string;
      };
      if (res.status === 401) {
        router.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
        return;
      }
      if (res.status === 404) {
        throw new Error(t('detail.notFound'));
      }
      if (!res.ok || !json.success || !json.data) {
        throw new Error(json.error || t('detail.loadError'));
      }
      setRecipe(json.data);
      writeOffline(`${DETAIL_CACHE_PREFIX}${recipeId}`, json.data);
      setUsingOfflineCopy(false);
    } catch (e) {
      const cached = readOffline<RecipeDetail>(`${DETAIL_CACHE_PREFIX}${recipeId}`);
      if (cached) {
        setRecipe(cached);
        setUsingOfflineCopy(true);
        setError(null);
      } else {
        setError(e instanceof Error ? e.message : t('detail.loadError'));
        setRecipe(null);
      }
    } finally {
      setLoading(false);
    }
  }, [recipeId, router, callbackUrl, t]);

  useEffect(() => {
    if (status === 'authenticated') {
      loadRecipe();
    } else if (status === 'unauthenticated') {
      if (!online && recipeId) {
        const cached = readOffline<RecipeDetail>(`${DETAIL_CACHE_PREFIX}${recipeId}`);
        if (cached) {
          setRecipe(cached);
          setUsingOfflineCopy(true);
        }
      }
      setLoading(false);
    }
  }, [status, online, recipeId, loadRecipe]);

  if (status === 'unauthenticated' && online) {
    return null;
  }

  const groceryCandidates = (recipe?.ingredients ?? []).filter(
    (ingredient) => ingredient.name.trim() !== ''
  );

  return (
    <>
      <AppHeader
        title={t('detail.title')}
        back="/recipes"
        backLabel={t('detail.back')}
        status={<OfflineIndicator online={online} />}
        actions={
          <>
            <Tooltip title={t('share.action')}>
              <span>
                <IconButton
                  aria-label={t('share.action')}
                  onClick={() => setShareOpen(true)}
                  disabled={!recipe || !online}
                >
                  <ShareIcon />
                </IconButton>
              </span>
            </Tooltip>
            <IconButton
              aria-label={t('recipes.moreActions')}
              onClick={(e) => setMoreAnchor(e.currentTarget)}
              disabled={!recipe}
            >
              <MoreVertIcon />
            </IconButton>
          </>
        }
      />

      <Menu
        anchorEl={moreAnchor}
        open={Boolean(moreAnchor)}
        onClose={() => setMoreAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
      >
        <MenuItem
          disabled={!online}
          onClick={() => {
            setMoreAnchor(null);
            if (recipe) router.push(`/recipes/${encodeURIComponent(recipe.id)}/edit`);
          }}
        >
          <ListItemIcon>
            <EditIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('common.edit')}</ListItemText>
        </MenuItem>
        <MenuItem
          onClick={() => {
            setMoreAnchor(null);
            if (recipe) downloadRecipeExport([recipe], slugify(recipe.title));
          }}
        >
          <ListItemIcon>
            <DownloadIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('common.export')}</ListItemText>
        </MenuItem>
      </Menu>

      <Container maxWidth="md" sx={{ mt: { xs: 2, sm: 3 }, mb: 4 }}>
        {error && (
          <Alert severity="error" sx={{ mb: 3 }}>
            {error}
          </Alert>
        )}

        {usingOfflineCopy && (
          <Alert severity="info" sx={{ mb: 3 }}>
            {t('offline.cachedRecipes')}
          </Alert>
        )}

        {status === 'loading' || loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
            <CircularProgress />
          </Box>
        ) : recipe ? (
          <RecipeView
            recipe={recipe}
            actions={
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                <Button
                  fullWidth
                  size="large"
                  variant="contained"
                  startIcon={<ShoppingCartIcon />}
                  onClick={() => setGroceryOpen(true)}
                  disabled={!groceryCandidates.length}
                >
                  {t('detail.toShoppingList')}
                </Button>
                <Button
                  fullWidth
                  size="large"
                  variant="outlined"
                  startIcon={<CalendarMonthIcon />}
                  onClick={() => setPlanOpen(true)}
                  disabled={!online}
                >
                  {t('detail.planMeal')}
                </Button>
              </Stack>
            }
          />
        ) : null}
      </Container>

      <PlanRecipeDialog
        open={planOpen}
        recipe={recipe ?? undefined}
        defaultDate={isoDate(new Date())}
        onClose={() => setPlanOpen(false)}
        onPlanned={(title) => setPlanNotice(t('planner.added', { title }))}
      />

      <Snackbar
        open={planNotice !== null}
        autoHideDuration={5000}
        onClose={() => setPlanNotice(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          severity="success"
          onClose={() => setPlanNotice(null)}
          action={
            <Button color="inherit" size="small" onClick={() => router.push('/planner')}>
              {t('planner.viewPlan')}
            </Button>
          }
        >
          {planNotice}
        </Alert>
      </Snackbar>

      <ShareRecipeDialog
        open={shareOpen}
        recipeId={recipe?.id}
        onClose={() => setShareOpen(false)}
      />

      <AddToGroceryDialog
        open={groceryOpen}
        recipeId={recipe?.id}
        ingredients={groceryCandidates}
        onClose={() => setGroceryOpen(false)}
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
