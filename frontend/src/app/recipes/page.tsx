'use client';

import {
  Container,
  Typography,
  Box,
  Button,
  Paper,
  CircularProgress,
  Alert,
  Stack,
  IconButton,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  TextField,
  InputAdornment,
  Snackbar,
  Tooltip,
  Fab,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Checkbox,
  Chip,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteIcon from '@mui/icons-material/Delete';
import EditIcon from '@mui/icons-material/Edit';
import DownloadIcon from '@mui/icons-material/Download';
import UploadIcon from '@mui/icons-material/Upload';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import ShoppingCartIcon from '@mui/icons-material/ShoppingCartOutlined';
import AddLinkIcon from '@mui/icons-material/AddLink';
import PhotoCameraIcon from '@mui/icons-material/PhotoCameraOutlined';
import CalendarMonthIcon from '@mui/icons-material/CalendarMonthOutlined';
import MoreVertIcon from '@mui/icons-material/MoreVert';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import ChecklistIcon from '@mui/icons-material/Checklist';
import BoltIcon from '@mui/icons-material/BoltOutlined';
import {
  AddToGroceryDialog,
  groceryCandidates,
} from '../../components/AddToGroceryDialog';
import { PlanRecipeDialog } from '../../components/PlanRecipeDialog';
import { isoDate } from '../../lib/week';
import { ImportFromUrlDialog } from '../../components/ImportFromUrlDialog';
import { ImportFromPhotoDialog } from '../../components/ImportFromPhotoDialog';
import { AddRecipeImageDialog } from '../../components/AddRecipeImageDialog';
import { AiBadge } from '../../components/AiBadge';
import { useAiFeatures } from '../../lib/aiFeatures';
import {
  CalorieEstimateError,
  requestCalorieEstimate,
  useCalorieSettings,
} from '../../lib/calories';
import type { TranslationKey } from '../../i18n/translations';
import { AppHeader, floatingBottom } from '../../components/AppHeader';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { useSession } from 'next-auth/react';
import { downloadRecipeExport, exportDateStamp } from '../../lib/recipeExport';
import { useTranslation } from '../../i18n/LanguageProvider';
import { capitalize } from '../../lib/text';
import {
  saveRecipeListPosition,
  takeRecipeListPosition,
  type RecipeListPosition,
} from '../../lib/recipeListPosition';
import { OfflineIndicator } from '../../components/OfflineIndicator';
import { isOnlineNow, useOnline } from '../../lib/useOnline';
import {
  applyServerRecipe,
  getLocalRecipe,
  getLocalRecipes,
  hasLocalRecipes,
  isLocalRecipeId,
  syncedRecipeId,
  type LocalRecipe,
} from '../../lib/localDb';
import {
  RequestError,
  UnauthorizedError,
  deleteRecipes,
  refreshRecipes,
  setRecipeImage,
} from '../../lib/recipeSync';
import {
  useLocalChanges,
  useLocalUserId,
  useSignInRequired,
  usePendingRecipeChanges,
} from '../../lib/useLocalUser';
import { RecipeCards, ingredientNames, type RecipeSummary } from '../../components/RecipeCards';
import { readSharedLink } from '../../lib/shareTarget';
import { ListPagination } from '../../components/ListPagination';
import { PAGE_SIZE_OPTIONS, usePageSize } from '../../lib/pageSize';

const BULK_DELETE_PREVIEW = 5;

type RecipeListItem = RecipeSummary;

/** Everything a search term may match: title, description, ingredients and tags. */
const searchHaystack = (recipe: RecipeListItem) =>
  [
    recipe.title,
    recipe.description ?? '',
    ingredientNames(recipe),
    (recipe.tags ?? []).join(' '),
  ]
    .join(' ')
    .toLowerCase();

export default function RecipesPage() {
  const router = useRouter();
  const { status } = useSession();
  const { t, tPlural } = useTranslation();
  const online = useOnline();
  const aiFeatures = useAiFeatures(status === 'authenticated' && online);
  const { settings: calorieSettings } = useCalorieSettings();
  const calorieTracking = calorieSettings.calorieTracking;
  const canCountCalories = calorieTracking && aiFeatures.calorie_estimate;
  const signInRequired = useSignInRequired();
  const userId = useLocalUserId();
  const pendingChanges = usePendingRecipeChanges(userId);
  const [recipes, setRecipes] = useState<RecipeListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RecipeListItem | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteDialogError, setDeleteDialogError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [groceryTarget, setGroceryTarget] = useState<RecipeListItem | null>(null);
  const [plannerTarget, setPlannerTarget] = useState<RecipeListItem | null>(null);
  const [plannerNotice, setPlannerNotice] = useState<string | null>(null);
  const [groceryAdded, setGroceryAdded] = useState<number | null>(null);
  const [usingOfflineCopy, setUsingOfflineCopy] = useState(false);
  const [urlImportOpen, setUrlImportOpen] = useState(false);
  const [photoImportOpen, setPhotoImportOpen] = useState(false);
  const [imageTarget, setImageTarget] = useState<RecipeListItem | null>(null);
  const [moreAnchor, setMoreAnchor] = useState<HTMLElement | null>(null);
  const [selecting, setSelecting] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [bulkDeleteError, setBulkDeleteError] = useState<string | null>(null);
  const [bulkNotice, setBulkNotice] = useState<string | null>(null);
  const [countingId, setCountingId] = useState<string | null>(null);
  const [sharedUrl, setSharedUrl] = useState<string | undefined>(undefined);
  const [shareNoLink, setShareNoLink] = useState(false);
  const [pageSize, setPageSize] = usePageSize();
  const [page, setPage] = useState(1);
  const listTopRef = useRef<HTMLDivElement | null>(null);
  /** Position saved when a recipe was opened/edited, held until the list is shown again. */
  const pendingPosition = useRef<RecipeListPosition | null>(null);

  // Read after mount (not in the initial state) so server and client render the same markup.
  useEffect(() => {
    const saved = takeRecipeListPosition();
    if (!saved) return;
    pendingPosition.current = saved;
    setSearch(saved.search);
    setTagFilter(saved.tagFilter);
    setPage(saved.page);
  }, []);

  /**
   * All whitespace-separated terms must match, so extra words narrow the list.
   * A tag picked from a card additionally keeps only recipes carrying exactly that tag.
   */
  const filteredRecipes = useMemo(() => {
    const terms = search.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const tag = tagFilter?.trim().toLowerCase();
    if (terms.length === 0 && !tag) return recipes;
    return recipes.filter((recipe) => {
      if (tag && !(recipe.tags ?? []).some((name) => name.trim().toLowerCase() === tag)) return false;
      const haystack = searchHaystack(recipe);
      return terms.every((term) => haystack.includes(term));
    });
  }, [recipes, search, tagFilter]);
  const filtering = Boolean(search.trim() || tagFilter);

  // A new search, tag or page size starts again from the first page.
  // While a saved position is being restored, keep its page instead.
  useEffect(() => {
    setPage(pendingPosition.current?.page ?? 1);
  }, [search, tagFilter, pageSize]);

  // Scroll back only once the cards are on screen, otherwise there is nothing to scroll to.
  useEffect(() => {
    const saved = pendingPosition.current;
    if (!saved || loading) return;
    pendingPosition.current = null;
    if (saved.scrollY > 0) window.scrollTo(0, saved.scrollY);
  }, [loading, recipes]);

  /** Clamped so deleting the last recipes on the final page falls back to the previous one. */
  const pageCount = Math.max(1, Math.ceil(filteredRecipes.length / pageSize));
  const currentPage = Math.min(page, pageCount);
  const pagedRecipes = useMemo(
    () => filteredRecipes.slice((currentPage - 1) * pageSize, currentPage * pageSize),
    [filteredRecipes, currentPage, pageSize]
  );

  const goToPage = (next: number) => {
    setPage(next);
    listTopRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
  };

  /** Leaves the list for a recipe page, remembering where the user was. */
  const openRecipePage = (url: string) => {
    saveRecipeListPosition({ search, tagFilter, page: currentPage, scrollY: window.scrollY });
    router.push(url);
  };

  const clearFilters = () => {
    setSearch('');
    setTagFilter(null);
  };

  /** Clicking the active tag again removes the filter. */
  const toggleTagFilter = (tag: string) =>
    setTagFilter((current) => (current?.toLowerCase() === tag.toLowerCase() ? null : tag));

  /** Selected recipes that are still in the list, in list order. */
  const selectedRecipes = useMemo(
    () => recipes.filter((recipe) => selectedIds.has(recipe.id)),
    [recipes, selectedIds]
  );
  const visibleSelectedCount = filteredRecipes.filter((recipe) => selectedIds.has(recipe.id)).length;
  const allVisibleSelected =
    filteredRecipes.length > 0 && visibleSelectedCount === filteredRecipes.length;

  const exitSelection = () => {
    setSelecting(false);
    setSelectedIds(new Set());
  };

  const toggleSelected = (recipe: RecipeListItem) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(recipe.id)) next.delete(recipe.id);
      else next.add(recipe.id);
      return next;
    });
  };

  /** Selects every recipe matching the current search, or clears them when all already are. */
  const toggleAllVisible = () => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      for (const recipe of filteredRecipes) {
        if (allVisibleSelected) next.delete(recipe.id);
        else next.add(recipe.id);
      }
      return next;
    });
  };

  useEffect(() => {
    if (signInRequired) {
      // Keep a shared link across sign-in so the import still opens afterwards.
      const search = window.location.search;
      router.replace(
        readSharedLink(search)
          ? `/login?callbackUrl=${encodeURIComponent(`/recipes${search}`)}`
          : '/login?callbackUrl=/recipes'
      );
    }
  }, [signInRequired, router]);

  // Opened from the system share sheet (Web Share Target, see public/manifest.json).
  useEffect(() => {
    if (status !== 'authenticated') return;
    const shared = readSharedLink(window.location.search);
    if (!shared) return;
    router.replace('/recipes');
    if (shared.url) {
      setSharedUrl(shared.url);
      setUrlImportOpen(true);
    } else {
      setShareNoLink(true);
    }
  }, [status, router]);

  /**
   * Local first: show the recipes saved on this device straight away, then
   * refresh them from the server (sending any offline changes first).
   */
  const loadRecipes = useCallback(async () => {
    if (!userId) return;
    setError(null);
    const hasLocal = await hasLocalRecipes(userId);
    if (hasLocal) {
      setRecipes(await getLocalRecipes(userId));
      setLoading(false);
    } else {
      setLoading(true);
    }

    // online starts optimistic on the first render, so also ask the browser.
    if (!online || !isOnlineNow()) {
      setUsingOfflineCopy(hasLocal);
      if (!hasLocal) setError(t('recipes.loadError'));
      setLoading(false);
      return;
    }

    try {
      setRecipes(await refreshRecipes(userId));
      setUsingOfflineCopy(false);
    } catch (e) {
      if (e instanceof UnauthorizedError) {
        router.replace('/login?callbackUrl=/recipes');
        return;
      }
      if (hasLocal) {
        setUsingOfflineCopy(true);
      } else {
        setError(
          e instanceof RequestError
            ? e.serverMessage || t('recipes.loadError')
            : e instanceof Error
              ? e.message
              : t('recipes.loadError')
        );
        setRecipes([]);
      }
    } finally {
      setLoading(false);
    }
  }, [userId, online, router, t]);

  useEffect(() => {
    if (userId) {
      void loadRecipes();
    } else if (status === 'unauthenticated') {
      setLoading(false);
    }
  }, [userId, status, loadRecipes]);

  // A background sync can swap temporary ids for server ids or drop rejected changes.
  useLocalChanges(() => {
    if (userId) void getLocalRecipes(userId).then(setRecipes);
  });

  const handleExportAll = () => {
    if (recipes.length === 0) return;
    downloadRecipeExport(recipes, `my-recipes-${exportDateStamp()}`);
  };

  const handleImportFile = async (file: File) => {
    setImporting(true);
    setError(null);
    setImportResult(null);
    try {
      const text = await file.text();
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch {
        throw new Error(t('recipes.import.invalidJson'));
      }

      const res = await fetch('/api/recipes/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: { imported?: number; skipped?: number };
        error?: string;
      };

      if (res.status === 401) {
        router.replace('/login?callbackUrl=/recipes');
        return;
      }
      if (!res.ok || !json.success) {
        throw new Error(json.error || t('recipes.import.failed'));
      }

      const imported = json.data?.imported ?? 0;
      const skipped = json.data?.skipped ?? 0;
      setImportResult(
        [
          tPlural('recipes.import.success', imported),
          skipped > 0 ? tPlural('recipes.import.skipped', skipped) : null,
        ]
          .filter(Boolean)
          .join(' ')
      );
      await loadRecipes();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('recipes.import.failed'));
    } finally {
      setImporting(false);
    }
  };

  const handleImageSave = async (imageUrl: string) => {
    if (!imageTarget || !userId) return;
    // The device copy is complete, so saving it with a photo keeps every other field.
    const local = await getLocalRecipe(userId, imageTarget.id);
    if (!local) throw new Error('Recipe not found on this device');
    try {
      const { recipe, queued } = await setRecipeImage(userId, local, imageUrl);
      setRecipes((prev) => prev.map((item) => (item.id === imageTarget.id ? recipe : item)));
      if (queued) setBulkNotice(t('offline.changesQueued'));
    } catch (e) {
      if (e instanceof UnauthorizedError) {
        router.replace('/login?callbackUrl=/recipes');
        return;
      }
      throw e;
    }
  };

  /** Counts a recipe's calories with AI; the server saves them on the recipe. */
  const countCalories = async (target: RecipeListItem) => {
    setCountingId(target.id);
    try {
      const estimate = await requestCalorieEstimate<LocalRecipe>({ recipeId: target.id });
      setRecipes((prev) =>
        prev.map((item) =>
          item.id === target.id
            ? { ...item, calories: estimate.caloriesPerServing }
            : item
        )
      );
      setBulkNotice(
        t('calories.counted', { title: target.title, count: estimate.caloriesPerServing })
      );
      if (userId && estimate.recipe) await applyServerRecipe(userId, estimate.recipe);
    } catch (e) {
      const code = e instanceof CalorieEstimateError ? e.code : 'generic';
      setBulkNotice(t(`calories.error.${code}` as TranslationKey));
    } finally {
      setCountingId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget || !userId) return;
    setDeletingId(deleteTarget.id);
    setDeleteDialogError(null);
    try {
      const { queued } = await deleteRecipes(userId, [deleteTarget.id]);
      setRecipes((prev) => prev.filter((r) => r.id !== deleteTarget.id));
      setDeleteTarget(null);
      if (queued) setBulkNotice(t('offline.changesQueued'));
    } catch (e) {
      if (e instanceof UnauthorizedError) {
        router.replace('/login?callbackUrl=/recipes');
        return;
      }
      setDeleteDialogError(
        e instanceof RequestError
          ? e.serverMessage ||
              (e.status === 404 ? t('recipes.delete.notFound') : t('recipes.delete.failed'))
          : t('recipes.delete.network')
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleBulkDeleteConfirm = async () => {
    const ids = selectedRecipes.map((recipe) => recipe.id);
    if (ids.length === 0 || !userId) return;
    setBulkDeleting(true);
    setBulkDeleteError(null);
    try {
      const { deleted, notFound, queued } = await deleteRecipes(userId, ids, { bulk: true });
      // Recipes the backend could not find are gone for this user too, so drop them as well.
      const gone = new Set([...deleted, ...notFound]);
      setRecipes((prev) => prev.filter((recipe) => !gone.has(recipe.id)));
      setBulkNotice(
        [
          tPlural('recipes.bulkDelete.done', deleted.length),
          notFound.length > 0 ? tPlural('recipes.bulkDelete.missing', notFound.length) : null,
          queued ? t('offline.changesQueued') : null,
        ]
          .filter(Boolean)
          .join(' ')
      );
      setBulkDeleteOpen(false);
      exitSelection();
    } catch (e) {
      if (e instanceof UnauthorizedError) {
        router.replace('/login?callbackUrl=/recipes');
        return;
      }
      setBulkDeleteError(
        e instanceof RequestError
          ? e.serverMessage || t('recipes.bulkDelete.failed')
          : t('recipes.delete.network')
      );
    } finally {
      setBulkDeleting(false);
    }
  };

  if (signInRequired) {
    return null;
  }

  return (
    <>
      <AppHeader
        title={t('recipes.title')}
        status={<OfflineIndicator online={online} pending={pendingChanges} />}
        actions={
          <>
            <Tooltip title={t('recipes.moreActions')}>
              <IconButton
                aria-label={t('recipes.moreActions')}
                aria-haspopup="true"
                aria-controls={moreAnchor ? 'recipes-more-menu' : undefined}
                aria-expanded={moreAnchor ? 'true' : undefined}
                onClick={(e) => setMoreAnchor(e.currentTarget)}
              >
                <MoreVertIcon />
              </IconButton>
            </Tooltip>
            <Menu
              id="recipes-more-menu"
              anchorEl={moreAnchor}
              open={Boolean(moreAnchor)}
              onClose={() => setMoreAnchor(null)}
              onClick={() => setMoreAnchor(null)}
              transformOrigin={{ horizontal: 'right', vertical: 'top' }}
              anchorOrigin={{ horizontal: 'right', vertical: 'bottom' }}
            >
              <MenuItem onClick={() => setUrlImportOpen(true)} disabled={!online}>
                <ListItemIcon>
                  <AddLinkIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('urlImport.action')}</ListItemText>
                {aiFeatures.url_import_fallback ? <AiBadge /> : null}
              </MenuItem>
              {aiFeatures.photo_import ? (
                <MenuItem onClick={() => setPhotoImportOpen(true)} disabled={!online}>
                  <ListItemIcon>
                    <PhotoCameraIcon fontSize="small" />
                  </ListItemIcon>
                  <ListItemText>{t('photoImport.action')}</ListItemText>
                  <AiBadge />
                </MenuItem>
              ) : null}
              <MenuItem
                onClick={() => fileInputRef.current?.click()}
                disabled={importing || !online}
              >
                <ListItemIcon>
                  <UploadIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>
                  {importing ? t('common.importing') : t('common.import')}
                </ListItemText>
              </MenuItem>
              <MenuItem onClick={handleExportAll} disabled={loading || recipes.length === 0}>
                <ListItemIcon>
                  <DownloadIcon fontSize="small" />
                </ListItemIcon>
                <ListItemText>{t('recipes.exportAll')}</ListItemText>
              </MenuItem>
            </Menu>
          </>
        }
      />

      <Container maxWidth="lg" sx={{ mt: { xs: 2, sm: 3 }, mb: 14 }}>
        <input
          ref={fileInputRef}
          type="file"
          accept="application/json,.json"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            // Reset so picking the same file again still fires onChange.
            e.target.value = '';
            if (file) handleImportFile(file);
          }}
        />

        {!loading && online ? (
          <Paper
            sx={{
              mb: 3,
              p: { xs: 2, sm: 2.5 },
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              flexWrap: { xs: 'wrap', sm: 'nowrap' },
            }}
          >
            <Box
              sx={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                bgcolor: 'background.elevated',
                color: 'warning.main',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <AutoAwesomeIcon />
            </Box>
            <Box sx={{ flex: 1, minWidth: 200 }}>
              <Typography variant="subtitle1" component="h2">
                {t('recipes.inspire.title')}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {t('recipes.inspire.body')}
              </Typography>
            </Box>
            <Button variant="outlined" startIcon={<AddLinkIcon />} onClick={() => setUrlImportOpen(true)}>
              {t('recipes.inspire.cta')}
            </Button>
          </Paper>
        ) : null}

        {!loading && recipes.length > 0 ? (
          <Box sx={{ mb: 3 }}>
            {usingOfflineCopy ? (
              <Alert severity="info" sx={{ mb: 2 }}>
                {t('offline.cachedRecipes')}
              </Alert>
            ) : null}
            <TextField
              fullWidth
              type="search"
              placeholder={t('recipes.search.placeholder')}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              inputProps={{ 'aria-label': t('recipes.search.label') }}
              sx={{
                '& .MuiOutlinedInput-root': {
                  borderRadius: 4,
                  bgcolor: 'background.paper',
                  minHeight: 56,
                },
              }}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <SearchIcon />
                  </InputAdornment>
                ),
                endAdornment: search ? (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      aria-label={t('recipes.search.clear')}
                      onClick={() => setSearch('')}
                    >
                      <ClearIcon fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ) : null,
              }}
            />
            {tagFilter ? (
              <Chip
                color="primary"
                label={t('recipes.tagFilter.active', { tag: capitalize(tagFilter) })}
                onDelete={() => setTagFilter(null)}
                deleteIcon={<ClearIcon aria-label={t('recipes.tagFilter.clear')} />}
                sx={{ mt: 1.5 }}
              />
            ) : null}
            <Stack
              ref={listTopRef}
              direction="row"
              alignItems="center"
              justifyContent="space-between"
              spacing={2}
              sx={{ mt: 3, scrollMarginTop: 96 }}
            >
              <Typography variant="overline" color="text.secondary" sx={{ lineHeight: 1.4 }}>
                {t('recipes.collection')}
              </Typography>
              <Stack direction="row" alignItems="center" spacing={1}>
                <Button
                  size="small"
                  startIcon={selecting ? <ClearIcon /> : <ChecklistIcon />}
                  onClick={() => (selecting ? exitSelection() : setSelecting(true))}
                >
                  {selecting ? t('recipes.select.cancel') : t('recipes.select.start')}
                </Button>
                <Typography
                  variant="caption"
                  sx={{
                    px: 1.5,
                    py: 0.5,
                    borderRadius: 9999,
                    bgcolor: 'background.elevated',
                    fontWeight: 700,
                    color: 'primary.main',
                  }}
                >
                  {filtering
                    ? tPlural('recipes.search.results', filteredRecipes.length)
                    : tPlural('recipes.collectionCount', recipes.length)}
                </Typography>
              </Stack>
            </Stack>
          </Box>
        ) : null}

        {importResult && (
          <Alert severity="success" sx={{ mb: 3 }} onClose={() => setImportResult(null)}>
            {importResult}
          </Alert>
        )}

        {error && (
          <Alert severity="error" sx={{ mb: 3 }} onClose={() => setError(null)}>
            {error}
            <Typography component="span" variant="body2" display="block" sx={{ mt: 1 }}>
              {t('recipes.loadErrorHelp')}
            </Typography>
          </Alert>
        )}

        {status === 'loading' || loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
            <CircularProgress />
          </Box>
        ) : recipes.length === 0 ? (
          <Paper sx={{ p: { xs: 3, sm: 5 }, textAlign: 'center' }}>
            <Typography variant="h5" gutterBottom>
              {t('recipes.empty.title')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              {t('recipes.empty.body')}
            </Typography>
            <Stack direction="row" spacing={1} justifyContent="center" flexWrap="wrap" useFlexGap>
              <Button
                variant="contained"
                startIcon={<AddIcon />}
                onClick={() => router.push('/recipes/add')}
              >
                {t('recipes.empty.cta')}
              </Button>
              <Button
                variant="outlined"
                startIcon={<UploadIcon />}
                onClick={() => fileInputRef.current?.click()}
                disabled={importing}
              >
                {importing ? t('common.importing') : t('recipes.empty.importCta')}
              </Button>
            </Stack>
          </Paper>
        ) : filteredRecipes.length === 0 ? (
          <Paper sx={{ p: { xs: 3, sm: 5 }, textAlign: 'center' }}>
            <Typography variant="h6" gutterBottom>
              {t('recipes.search.noResults.title')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 3 }}>
              {t('recipes.search.noResults.body', {
                query: [search.trim(), tagFilter ? `#${tagFilter}` : ''].filter(Boolean).join(' '),
              })}
            </Typography>
            <Button variant="outlined" startIcon={<ClearIcon />} onClick={clearFilters}>
              {t('recipes.search.clear')}
            </Button>
          </Paper>
        ) : (
          <>
            <RecipeCards
              recipes={pagedRecipes}
              onOpen={(recipe) => openRecipePage(`/recipes/${encodeURIComponent(recipe.id)}`)}
              onToggleSelect={selecting ? toggleSelected : undefined}
              selectedIds={selectedIds}
              onAddImage={userId ? setImageTarget : undefined}
              onTagClick={toggleTagFilter}
              showCalories={calorieTracking}
              renderActions={(recipe) => (
                <>
                  {canCountCalories && recipe.calories == null ? (
                    <Tooltip title={t('calories.countRecipe')}>
                      <span>
                        <IconButton
                          aria-label={t('calories.countAria', { title: recipe.title })}
                          onClick={() => void countCalories(recipe)}
                          disabled={
                            deletingId !== null ||
                            countingId !== null ||
                            !online ||
                            isLocalRecipeId(recipe.id)
                          }
                        >
                          {countingId === recipe.id ? (
                            <CircularProgress size={20} />
                          ) : (
                            <BoltIcon />
                          )}
                        </IconButton>
                      </span>
                    </Tooltip>
                  ) : null}
                  <IconButton
                    aria-label={t('planner.addAria', { title: recipe.title })}
                    onClick={() => setPlannerTarget(recipe)}
                    disabled={deletingId !== null || !online || isLocalRecipeId(recipe.id)}
                  >
                    <CalendarMonthIcon />
                  </IconButton>
                  <IconButton
                    aria-label={t('grocery.addAria', { title: recipe.title })}
                    onClick={() => setGroceryTarget(recipe)}
                    disabled={deletingId !== null || !groceryCandidates(recipe).length}
                  >
                    <ShoppingCartIcon />
                  </IconButton>
                  <IconButton
                    aria-label={t('recipes.editAria', { title: recipe.title })}
                    onClick={() => openRecipePage(`/recipes/${encodeURIComponent(recipe.id)}/edit`)}
                    disabled={deletingId !== null}
                  >
                    <EditIcon />
                  </IconButton>
                  <IconButton
                    aria-label={t('recipes.deleteAria', { title: recipe.title })}
                    onClick={() => {
                      setDeleteDialogError(null);
                      setDeleteTarget(recipe);
                    }}
                    disabled={deletingId !== null}
                    color="error"
                  >
                    <DeleteIcon />
                  </IconButton>
                </>
              )}
            />
            {filteredRecipes.length > PAGE_SIZE_OPTIONS[0] ? (
              <ListPagination
                page={currentPage}
                pageSize={pageSize}
                total={filteredRecipes.length}
                onPageChange={goToPage}
                onPageSizeChange={setPageSize}
              />
            ) : null}
          </>
        )}
      </Container>

      {selecting ? (
        <Paper
          role="toolbar"
          aria-label={t('recipes.bulkDelete.action')}
          elevation={6}
          sx={{
            position: 'fixed',
            bottom: floatingBottom,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 'min(640px, calc(100% - 32px))',
            px: 1.5,
            py: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            zIndex: (theme) => theme.zIndex.appBar,
          }}
        >
          <Checkbox
            checked={allVisibleSelected}
            indeterminate={visibleSelectedCount > 0 && !allVisibleSelected}
            onChange={toggleAllVisible}
            disabled={filteredRecipes.length === 0}
            inputProps={{ 'aria-label': t('recipes.select.all') }}
          />
          <Typography variant="body2" sx={{ flex: 1, fontWeight: 600 }} aria-live="polite">
            {tPlural('recipes.select.count', selectedRecipes.length)}
          </Typography>
          <Button onClick={exitSelection}>{t('common.cancel')}</Button>
          <Button
            variant="contained"
            color="error"
            startIcon={<DeleteIcon />}
            disabled={selectedRecipes.length === 0}
            onClick={() => {
              setBulkDeleteError(null);
              setBulkDeleteOpen(true);
            }}
          >
            {t('recipes.bulkDelete.action')}
          </Button>
        </Paper>
      ) : (
        <Fab
          variant="extended"
          color="primary"
          onClick={() => router.push('/recipes/add')}
          sx={{ position: 'fixed', right: { xs: 16, md: 32 }, bottom: floatingBottom }}
        >
          <AddIcon />
          {t('recipes.newRecipe')}
        </Fab>
      )}

      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => {
          if (!deletingId) {
            setDeleteTarget(null);
            setDeleteDialogError(null);
          }
        }}
      >
        <DialogTitle>{t('recipes.delete.title')}</DialogTitle>
        <DialogContent>
          {deleteDialogError ? (
            <Alert severity="error" sx={{ mb: 2 }} onClose={() => setDeleteDialogError(null)}>
              {deleteDialogError}
            </Alert>
          ) : null}
          <DialogContentText>
            {t('recipes.delete.body', { title: deleteTarget?.title ?? '' })}
          </DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button
            onClick={() => {
              setDeleteTarget(null);
              setDeleteDialogError(null);
            }}
            disabled={deletingId !== null}
          >
            {t('common.cancel')}
          </Button>
          <Button
            onClick={handleDeleteConfirm}
            color="error"
            variant="contained"
            disabled={deletingId !== null}
          >
            {deletingId ? t('common.deleting') : t('common.delete')}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={bulkDeleteOpen}
        onClose={() => {
          if (!bulkDeleting) setBulkDeleteOpen(false);
        }}
      >
        <DialogTitle>{t('recipes.bulkDelete.title')}</DialogTitle>
        <DialogContent>
          {bulkDeleteError ? (
            <Alert severity="error" sx={{ mb: 2 }} onClose={() => setBulkDeleteError(null)}>
              {bulkDeleteError}
            </Alert>
          ) : null}
          <DialogContentText>
            {tPlural('recipes.bulkDelete.body', selectedRecipes.length)}
          </DialogContentText>
          <Box component="ul" sx={{ mt: 1.5, mb: 0, pl: 3 }}>
            {selectedRecipes.slice(0, BULK_DELETE_PREVIEW).map((recipe) => (
              <Typography component="li" variant="body2" key={recipe.id}>
                {recipe.title}
              </Typography>
            ))}
          </Box>
          {selectedRecipes.length > BULK_DELETE_PREVIEW ? (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5, pl: 3 }}>
              {tPlural('recipes.bulkDelete.more', selectedRecipes.length - BULK_DELETE_PREVIEW)}
            </Typography>
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setBulkDeleteOpen(false)} disabled={bulkDeleting}>
            {t('common.cancel')}
          </Button>
          <Button
            onClick={handleBulkDeleteConfirm}
            color="error"
            variant="contained"
            disabled={bulkDeleting || selectedRecipes.length === 0}
          >
            {bulkDeleting ? t('common.deleting') : t('common.delete')}
          </Button>
        </DialogActions>
      </Dialog>

      <ImportFromUrlDialog
        open={urlImportOpen}
        initialUrl={sharedUrl}
        onClose={() => {
          setUrlImportOpen(false);
          setSharedUrl(undefined);
        }}
      />

      <ImportFromPhotoDialog open={photoImportOpen} onClose={() => setPhotoImportOpen(false)} />

      {imageTarget ? (
        <AddRecipeImageDialog
          open
          recipe={imageTarget}
          aiAvailable={aiFeatures.image_search}
          onClose={() => setImageTarget(null)}
          onSave={handleImageSave}
        />
      ) : null}

      <AddToGroceryDialog
        open={Boolean(groceryTarget)}
        recipeId={syncedRecipeId(groceryTarget?.id)}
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
      <PlanRecipeDialog
        calorieTracking={calorieTracking}
        open={Boolean(plannerTarget)}
        recipe={plannerTarget ?? undefined}
        defaultDate={isoDate(new Date())}
        onClose={() => setPlannerTarget(null)}
        onPlanned={(title) => setPlannerNotice(t('planner.added', { title }))}
      />

      <Snackbar
        open={plannerNotice !== null}
        autoHideDuration={5000}
        onClose={() => setPlannerNotice(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          severity="success"
          onClose={() => setPlannerNotice(null)}
          action={
            <Button color="inherit" size="small" onClick={() => router.push('/planner')}>
              {t('planner.viewPlan')}
            </Button>
          }
        >
          {plannerNotice}
        </Alert>
      </Snackbar>
      <Snackbar
        open={bulkNotice !== null}
        autoHideDuration={5000}
        onClose={() => setBulkNotice(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="success" onClose={() => setBulkNotice(null)}>
          {bulkNotice}
        </Alert>
      </Snackbar>
      <Snackbar
        open={shareNoLink}
        autoHideDuration={6000}
        onClose={() => setShareNoLink(false)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="warning" onClose={() => setShareNoLink(false)}>
          {t('recipes.share.noLink')}
        </Alert>
      </Snackbar>
    </>
  );
}
