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
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdfOutlined';
import PrintIcon from '@mui/icons-material/PrintOutlined';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCartOutlined';
import ShareIcon from '@mui/icons-material/Share';
import SoupKitchenIcon from '@mui/icons-material/SoupKitchenOutlined';
import { AddToGroceryDialog } from '../../../components/AddToGroceryDialog';
import { RecipeView } from '../../../components/RecipeView';
import { RecipePrintView } from '../../../components/RecipePrintView';
import { ShareRecipeDialog } from '../../../components/ShareRecipeDialog';
import { PlanRecipeDialog } from '../../../components/PlanRecipeDialog';
import { AppHeader } from '../../../components/AppHeader';
import {
  CookingMode,
  StartCookingDialog,
  cookingSteps,
  type FinishCookingValues,
} from '../../../components/CookingMode';
import { useRecipeTimerStarter } from '../../../components/RecipeTimerStarter';
import {
  type CookingSession,
  clearCookingSession,
  loadCookingSession,
  newCookingSession,
  saveCookingSession,
} from '../../../lib/cookingSession';
import { uploadRecipeImage } from '../../../lib/recipeImage';
import { isoDate } from '../../../lib/week';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';
import { useSession } from 'next-auth/react';
import { downloadRecipeExport, slugify } from '../../../lib/recipeExport';
import { downloadRecipePdf } from '../../../lib/recipePdf';
import { useDisplaySystem } from '../../../lib/measurementPreference';
import { useTranslation } from '../../../i18n/LanguageProvider';
import { OfflineIndicator } from '../../../components/OfflineIndicator';
import { useOnline } from '../../../lib/useOnline';
import { useCalorieSettings } from '../../../lib/calories';
import {
  getLocalRecipe,
  isLocalRecipeId,
  resolveSyncedId,
  syncedRecipeId,
  type LocalRecipe,
} from '../../../lib/localDb';
import {
  RequestError,
  UnauthorizedError,
  recipeValuesOf,
  refreshRecipe,
  saveRecipe,
  setRecipeImage,
} from '../../../lib/recipeSync';
import { useAiFeatures } from '../../../lib/aiFeatures';
import { AddRecipeImageDialog } from '../../../components/AddRecipeImageDialog';
import {
  useLocalChanges,
  useLocalUserId,
  useSignInRequired,
  usePendingRecipeChanges,
} from '../../../lib/useLocalUser';

type RecipeDetail = LocalRecipe;

export default function RecipeDetailPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const recipeId = Array.isArray(params?.id) ? params.id[0] : params?.id;
  const { status } = useSession();
  const { t, tPlural, locale } = useTranslation();
  const [displaySystem] = useDisplaySystem();
  const online = useOnline();
  const signInRequired = useSignInRequired();
  const userId = useLocalUserId();
  const pendingChanges = usePendingRecipeChanges(userId);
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
  const [pdfError, setPdfError] = useState(false);
  const [imageOpen, setImageOpen] = useState(false);
  const [imageQueued, setImageQueued] = useState(false);
  const aiFeatures = useAiFeatures(status === 'authenticated' && online);
  const { settings: calorieSettings } = useCalorieSettings();
  const [savedSession, setSavedSession] = useState<CookingSession | null>(null);
  const [startCookingOpen, setStartCookingOpen] = useState(false);
  const [cooking, setCooking] = useState<CookingSession | null>(null);
  const [cookingNotice, setCookingNotice] = useState<string | null>(null);
  const { requestTimer, timerDialog } = useRecipeTimerStarter(
    recipe ?? { id: recipeId ?? '', title: '', instructions: [] }
  );

  const callbackUrl = recipeId ? `/recipes/${encodeURIComponent(recipeId)}` : '/recipes';

  useEffect(() => {
    if (signInRequired) {
      router.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
    }
  }, [signInRequired, router, callbackUrl]);

  /** Shows the copy saved on this device. Returns whether there was one. */
  const showLocalCopy = useCallback(async () => {
    if (!recipeId || !userId) return false;
    const local = await getLocalRecipe(userId, recipeId);
    if (local) {
      setRecipe(local);
      return true;
    }
    // A recipe created offline gets a new id once it reaches the server.
    if (isLocalRecipeId(recipeId)) {
      const syncedId = await resolveSyncedId(userId, recipeId);
      if (syncedId) {
        router.replace(`/recipes/${encodeURIComponent(syncedId)}`);
        return true;
      }
    }
    return false;
  }, [recipeId, userId, router]);

  /** Local first: show the device's copy straight away, then refresh it from the server. */
  const loadRecipe = useCallback(async () => {
    if (!recipeId || !userId) return;
    setError(null);
    const hasLocal = await showLocalCopy();
    if (hasLocal) setLoading(false);

    if (!online || isLocalRecipeId(recipeId)) {
      setUsingOfflineCopy(hasLocal && !online);
      if (!hasLocal) {
        setError(isLocalRecipeId(recipeId) ? t('detail.notFound') : t('detail.loadError'));
        setRecipe(null);
      }
      setLoading(false);
      return;
    }

    try {
      const fresh = await refreshRecipe(userId, recipeId);
      if (fresh) {
        setRecipe(fresh);
        setUsingOfflineCopy(false);
      } else {
        throw new RequestError(404);
      }
    } catch (e) {
      if (e instanceof UnauthorizedError) {
        router.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
        return;
      }
      if (e instanceof RequestError && e.status === 404) {
        setError(t('detail.notFound'));
        setRecipe(null);
        setUsingOfflineCopy(false);
      } else if (hasLocal) {
        setUsingOfflineCopy(true);
      } else {
        setError(
          e instanceof RequestError
            ? e.serverMessage || t('detail.loadError')
            : e instanceof Error
              ? e.message
              : t('detail.loadError')
        );
        setRecipe(null);
      }
    } finally {
      setLoading(false);
    }
  }, [recipeId, userId, online, showLocalCopy, router, callbackUrl, t]);

  useEffect(() => {
    if (userId) {
      void loadRecipe();
    } else if (status === 'unauthenticated') {
      setLoading(false);
    }
  }, [userId, status, loadRecipe]);

  // An unfinished cooking session of this recipe, offered for resuming.
  useEffect(() => {
    if (!userId || !recipe?.id) return;
    let cancelled = false;
    void loadCookingSession(userId, recipe.id).then((session) => {
      if (!cancelled) setSavedSession(session);
    });
    return () => {
      cancelled = true;
    };
  }, [userId, recipe?.id, cooking]);

  // Follows a background sync, e.g. the recipe receiving its server id.
  useLocalChanges(() => {
    void showLocalCopy();
  });

  if (signInRequired) {
    return null;
  }

  const isLocalOnly = Boolean(recipe && isLocalRecipeId(recipe.id));
  const groceryCandidates = (recipe?.ingredients ?? []).filter(
    (ingredient) => ingredient.name.trim() !== ''
  );

  const startCooking = ({ resume, servings }: { resume: boolean; servings: number | null }) => {
    if (!recipe) return;
    const session =
      resume && savedSession ? { ...savedSession, servings } : newCookingSession(recipe.id, servings);
    if (userId) void saveCookingSession(userId, session);
    setStartCookingOpen(false);
    setCooking(session);
  };

  const finishCooking = async ({ rating, note, photo }: FinishCookingValues) => {
    if (!recipe || !userId) return;
    let imageUrl = recipe.imageUrl;
    if (photo) {
      const uploaded = await uploadRecipeImage(photo);
      if ('errorCode' in uploaded) throw new Error(t('cooking.photoFailed'));
      imageUrl = uploaded.url;
    }
    const trimmedNote = note.trim();
    const notes = trimmedNote
      ? [recipe.notes, `${new Date().toLocaleDateString(locale)}: ${trimmedNote}`].filter(Boolean).join('\n\n')
      : recipe.notes;
    const changed = (rating !== null && rating !== recipe.rating) || notes !== recipe.notes || imageUrl !== recipe.imageUrl;
    if (changed) {
      try {
        const saved = await saveRecipe(
          userId,
          { ...recipeValuesOf(recipe), rating: rating ?? recipe.rating, notes, imageUrl },
          recipe.id
        );
        setRecipe(saved.recipe);
        if (saved.queued) setImageQueued(true);
      } catch (e) {
        if (e instanceof UnauthorizedError) {
          router.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
          return;
        }
        throw e;
      }
    }
    await clearCookingSession(userId, recipe.id);
    setCooking(null);
    setSavedSession(null);
    setCookingNotice(t('cooking.finished'));
  };

  const handleImageSave = async (imageUrl: string) => {
    if (!recipe || !userId) return;
    try {
      const saved = await setRecipeImage(userId, recipe, imageUrl);
      setRecipe(saved.recipe);
      setImageQueued(saved.queued);
    } catch (e) {
      if (e instanceof UnauthorizedError) {
        router.replace(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
        return;
      }
      throw e;
    }
  };

  return (
    <>
      <AppHeader
        title={t('detail.title')}
        back="/recipes"
        backLabel={t('detail.back')}
        status={<OfflineIndicator online={online} pending={pendingChanges} />}
        actions={
          <>
            <Tooltip title={t('common.edit')}>
              <span>
                <IconButton
                  aria-label={t('common.edit')}
                  onClick={() => {
                    if (recipe) router.push(`/recipes/${encodeURIComponent(recipe.id)}/edit`);
                  }}
                  disabled={!recipe}
                >
                  <EditIcon />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title={t('share.action')}>
              <span>
                <IconButton
                  aria-label={t('share.action')}
                  onClick={() => setShareOpen(true)}
                  disabled={!recipe || !online || isLocalOnly}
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
        <MenuItem
          onClick={() => {
            setMoreAnchor(null);
            if (!recipe) return;
            downloadRecipePdf(recipe, t, locale, displaySystem).catch(() => setPdfError(true));
          }}
        >
          <ListItemIcon>
            <PictureAsPdfIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('detail.downloadPdf')}</ListItemText>
        </MenuItem>
        <MenuItem
          onClick={() => {
            setMoreAnchor(null);
            window.print();
          }}
        >
          <ListItemIcon>
            <PrintIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText>{t('detail.print')}</ListItemText>
        </MenuItem>
      </Menu>

      {recipe ? <RecipePrintView recipe={recipe} /> : null}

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
            showCalories={calorieSettings.calorieTracking}
            onAddImage={() => setImageOpen(true)}
            onStartTimer={requestTimer}
            recipeHref={(id) => `/recipes/${encodeURIComponent(id)}`}
            actions={
              <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5}>
                <Button
                  fullWidth
                  size="large"
                  variant="contained"
                  color="secondary"
                  startIcon={<SoupKitchenIcon />}
                  onClick={() => setStartCookingOpen(true)}
                  disabled={cookingSteps(recipe).length === 0}
                >
                  {savedSession ? t('cooking.continueAction') : t('cooking.startAction')}
                </Button>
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
                  disabled={!online || isLocalOnly}
                >
                  {t('detail.planMeal')}
                </Button>
              </Stack>
            }
          />
        ) : null}
      </Container>

      {recipe ? (
        <StartCookingDialog
          open={startCookingOpen}
          recipe={recipe}
          session={savedSession}
          onClose={() => setStartCookingOpen(false)}
          onStart={startCooking}
        />
      ) : null}

      {recipe && cooking ? (
        <CookingMode
          key={`${recipe.id}-${cooking.startedAt}`}
          recipe={recipe}
          userId={userId}
          initialSession={cooking}
          online={online}
          onClose={() => setCooking(null)}
          onFinish={finishCooking}
        />
      ) : null}

      {timerDialog}

      <Snackbar
        open={cookingNotice !== null}
        autoHideDuration={5000}
        onClose={() => setCookingNotice(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="success" onClose={() => setCookingNotice(null)}>
          {cookingNotice}
        </Alert>
      </Snackbar>

      <PlanRecipeDialog
        calorieTracking={calorieSettings.calorieTracking}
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

      <Snackbar
        open={pdfError}
        autoHideDuration={5000}
        onClose={() => setPdfError(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="error" onClose={() => setPdfError(false)}>
          {t('detail.pdfError')}
        </Alert>
      </Snackbar>

      <ShareRecipeDialog
        open={shareOpen}
        recipeId={recipe?.id}
        onClose={() => setShareOpen(false)}
      />

      {recipe && imageOpen ? (
        <AddRecipeImageDialog
          open
          recipe={recipe}
          aiAvailable={aiFeatures.image_search}
          onClose={() => setImageOpen(false)}
          onSave={handleImageSave}
        />
      ) : null}

      <Snackbar
        open={imageQueued}
        autoHideDuration={5000}
        onClose={() => setImageQueued(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="info" onClose={() => setImageQueued(false)}>
          {t('offline.changesQueued')}
        </Alert>
      </Snackbar>

      <AddToGroceryDialog
        open={groceryOpen}
        recipeId={syncedRecipeId(recipe?.id)}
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
