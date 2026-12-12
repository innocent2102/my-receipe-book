'use client';

import {
  Alert,
  Box,
  Button,
  ButtonBase,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Container,
  Grid,
  IconButton,
  Paper,
  Snackbar,
  Stack,
  Tooltip,
  Typography,
  alpha,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EventAvailableIcon from '@mui/icons-material/EventAvailable';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSession } from 'next-auth/react';
import { PlanRecipeDialog } from '../../components/PlanRecipeDialog';
import { RecipeThumbnail } from '../../components/RecipeThumbnail';
import type { RecipeSummary } from '../../components/RecipeCards';
import { OfflineIndicator } from '../../components/OfflineIndicator';
import { AppHeader } from '../../components/AppHeader';
import { useTranslation } from '../../i18n/LanguageProvider';
import { isOnlineNow, useOnline } from '../../lib/useOnline';
import { getLocalRecipes, isLocalRecipeId, readLocal, writeLocal } from '../../lib/localDb';
import { refreshRecipes } from '../../lib/recipeSync';
import { useLocalUserId, useSignInRequired } from '../../lib/useLocalUser';
import { isoDate, startOfWeek, addDays, weekDays } from '../../lib/week';
import { googleCalendarEventUrl } from '../../lib/googleCalendarLink';

type PlanEntry = {
  id: string;
  date: string;
  time?: string;
  googleEventId?: string;
  recipe: RecipeSummary;
};

const planCacheKey = (weekStart: string) => `planner.week.${weekStart}`;

export default function PlannerPage() {
  const router = useRouter();
  const { status } = useSession();
  const { t, locale } = useTranslation();
  const online = useOnline();
  const signInRequired = useSignInRequired();
  const userId = useLocalUserId();

  const [weekStart, setWeekStart] = useState(() => isoDate(startOfWeek(new Date())));
  const [entries, setEntries] = useState<PlanEntry[]>([]);
  const [recipes, setRecipes] = useState<RecipeSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [usingOfflineCopy, setUsingOfflineCopy] = useState(false);
  const [dialogDate, setDialogDate] = useState<string | null>(null);
  const [removingId, setRemovingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const days = useMemo(() => weekDays(weekStart), [weekStart]);
  const weekEnd = days[days.length - 1];

  const dayLabel = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'short' }),
    [locale]
  );
  const rangeLabel = useMemo(
    () => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long' }),
    [locale]
  );
  const weekdayShort = useMemo(
    () => new Intl.DateTimeFormat(locale, { weekday: 'short' }),
    [locale]
  );
  const currentWeekStart = isoDate(startOfWeek(new Date()));

  useEffect(() => {
    if (signInRequired) {
      router.replace('/login?callbackUrl=%2Fplanner');
    }
  }, [signInRequired, router]);

  /** Local first: show the week saved on this device, then refresh it from the server. */
  const loadWeek = useCallback(async () => {
    if (!userId) return;
    setError(null);
    const cached = await readLocal<PlanEntry[]>(userId, planCacheKey(weekStart));
    if (cached) {
      setEntries(cached);
      setLoading(false);
    } else {
      setEntries([]);
      setLoading(true);
    }

    // online starts optimistic on the first render, so also ask the browser.
    if (!online || !isOnlineNow()) {
      setUsingOfflineCopy(Boolean(cached));
      if (!cached) setError(t('planner.loadError'));
      setLoading(false);
      return;
    }

    try {
      const res = await fetch(
        `/api/meal-plans?from=${encodeURIComponent(weekStart)}&to=${encodeURIComponent(weekEnd)}`,
        { cache: 'no-store' }
      );
      const json = (await res.json()) as {
        success?: boolean;
        data?: PlanEntry[];
        error?: string;
      };
      if (res.status === 401) {
        router.replace('/login?callbackUrl=%2Fplanner');
        return;
      }
      if (!res.ok || !json.success || !Array.isArray(json.data)) {
        throw new Error(json.error || t('planner.loadError'));
      }
      setEntries(json.data);
      await writeLocal(userId, planCacheKey(weekStart), json.data);
      setUsingOfflineCopy(false);
    } catch (e) {
      if (cached) {
        setUsingOfflineCopy(true);
      } else {
        setError(e instanceof Error ? e.message : t('planner.loadError'));
        setEntries([]);
      }
    } finally {
      setLoading(false);
    }
  }, [userId, online, weekStart, weekEnd, router, t]);

  useEffect(() => {
    if (userId) {
      void loadWeek();
    } else if (status === 'unauthenticated') {
      setLoading(false);
    }
  }, [userId, status, loadWeek]);

  // The picker needs the recipe list: the device's copy first, then the server's.
  // Recipes created offline cannot be planned until they have synced.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    const show = (list: RecipeSummary[]) => {
      if (active) setRecipes(list.filter((recipe) => !isLocalRecipeId(recipe.id)));
    };

    const loadRecipes = async () => {
      show(await getLocalRecipes(userId));
      if (!online || !isOnlineNow()) return;
      try {
        show(await refreshRecipes(userId));
      } catch {
        // The copy on this device is good enough for picking a recipe.
      }
    };

    void loadRecipes();
    return () => {
      active = false;
    };
  }, [userId, online]);

  /** Opens Google Calendar with one event per meal, pre-filled and unsaved. */
  const openInGoogleCalendar = (entry: PlanEntry) => {
    const url = googleCalendarEventUrl({
      title: entry.recipe.title,
      date: entry.date,
      time: entry.time,
      details: [
        entry.recipe.description,
        `${window.location.origin}/recipes/${encodeURIComponent(entry.recipe.id)}`,
      ]
        .filter(Boolean)
        .join('\n\n'),
    });
    window.open(url, '_blank', 'noopener,noreferrer');
  };

  const handleRemove = async (entry: PlanEntry) => {
    setRemovingId(entry.id);
    setError(null);
    try {
      const res = await fetch(`/api/meal-plans?id=${encodeURIComponent(entry.id)}`, {
        method: 'DELETE',
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || t('planner.updateFailed'));
      }
      const next = entries.filter((item) => item.id !== entry.id);
      setEntries(next);
      if (userId) await writeLocal(userId, planCacheKey(weekStart), next);
    } catch (e) {
      setError(e instanceof Error ? e.message : t('planner.updateFailed'));
    } finally {
      setRemovingId(null);
    }
  };

  if (signInRequired) {
    return null;
  }

  const today = isoDate(new Date());

  return (
    <>
      <AppHeader title={t('planner.title')} status={<OfflineIndicator online={online} />} />

      <Container maxWidth="lg" sx={{ mt: { xs: 2, sm: 3 }, mb: 4 }}>
        <Paper
          sx={{
            p: { xs: 1, sm: 1.5 },
            mb: 2,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
          }}
        >
          <IconButton
            aria-label={t('planner.previousWeek')}
            onClick={() => setWeekStart(isoDate(addDays(weekStart, -7)))}
          >
            <ChevronLeftIcon />
          </IconButton>
          <Box sx={{ textAlign: 'center', minWidth: 0 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
              {rangeLabel.format(new Date(`${weekStart}T00:00:00`))} –{' '}
              {rangeLabel.format(new Date(`${weekEnd}T00:00:00`))}
            </Typography>
            {weekStart !== currentWeekStart ? (
              <Chip
                size="small"
                color="primary"
                label={t('planner.thisWeek')}
                onClick={() => setWeekStart(currentWeekStart)}
                sx={{ mt: 0.5 }}
              />
            ) : (
              <Chip size="small" label={t('planner.thisWeek')} sx={{ mt: 0.5 }} />
            )}
          </Box>
          <IconButton
            aria-label={t('planner.nextWeek')}
            onClick={() => setWeekStart(isoDate(addDays(weekStart, 7)))}
          >
            <ChevronRightIcon />
          </IconButton>
        </Paper>

        <Box
          sx={{
            display: 'flex',
            gap: 1,
            overflowX: 'auto',
            pb: 1,
            mb: 2,
            scrollbarWidth: 'none',
            '&::-webkit-scrollbar': { display: 'none' },
          }}
        >
          {days.map((day) => {
            const isToday = day === today;
            const hasMeals = entries.some((entry) => entry.date === day);
            const date = new Date(`${day}T00:00:00`);
            return (
              <ButtonBase
                key={day}
                onClick={() =>
                  document
                    .getElementById(`day-${day}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                }
                sx={{
                  flex: '1 0 56px',
                  flexDirection: 'column',
                  gap: 0.25,
                  py: 1,
                  borderRadius: 3,
                  border: 1,
                  borderColor: isToday ? 'primary.main' : 'divider',
                  bgcolor: isToday ? 'primary.main' : 'background.paper',
                  color: isToday ? 'primary.contrastText' : 'text.primary',
                }}
              >
                <Typography
                  variant="caption"
                  sx={{ textTransform: 'uppercase', fontWeight: 600, opacity: 0.8 }}
                >
                  {weekdayShort.format(date)}
                </Typography>
                <Typography variant="h6" sx={{ lineHeight: 1.1, fontWeight: 700 }}>
                  {date.getDate()}
                </Typography>
                <Box
                  sx={{
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    bgcolor: hasMeals
                      ? isToday
                        ? 'primary.contrastText'
                        : 'secondary.main'
                      : 'transparent',
                  }}
                />
              </ButtonBase>
            );
          })}
        </Box>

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
        ) : (
          <Grid container spacing={2}>
            {days.map((day) => {
              const dayEntries = entries.filter((entry) => entry.date === day);
              const isToday = day === today;

              return (
                <Grid item xs={12} sm={6} md={4} lg={3} key={day} id={`day-${day}`}>
                  <Card
                    sx={{
                      height: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      borderColor: isToday ? 'primary.main' : undefined,
                      bgcolor: isToday
                        ? (theme) => alpha(theme.palette.primary.main, 0.06)
                        : undefined,
                    }}
                  >
                    <CardContent sx={{ pb: 1, flex: 1, display: 'flex', flexDirection: 'column' }}>
                      <Stack direction="row" sx={{ alignItems: 'center', gap: 1, mb: 1 }}>
                        <Typography
                          variant="subtitle1"
                          color={isToday ? 'primary' : 'text.primary'}
                          sx={{ textTransform: 'capitalize', fontWeight: 700, flex: 1 }}
                        >
                          {dayLabel.format(new Date(`${day}T00:00:00`))}
                        </Typography>
                        {isToday ? (
                          <Chip size="small" color="primary" label={t('planner.today')} />
                        ) : null}
                      </Stack>

                      {dayEntries.length === 0 ? (
                        <Typography variant="body2" color="text.disabled" sx={{ py: 2, flex: 1 }}>
                          {t('planner.dayEmpty')}
                        </Typography>
                      ) : (
                        <Stack spacing={1} sx={{ flex: 1 }}>
                          {dayEntries.map((entry) => (
                            <Box
                              key={entry.id}
                              sx={{
                                display: 'flex',
                                alignItems: 'center',
                                gap: 1,
                                p: 1,
                                borderRadius: 2,
                                bgcolor: 'background.elevated',
                              }}
                            >
                              <ButtonBase
                                onClick={() =>
                                  router.push(`/recipes/${encodeURIComponent(entry.recipe.id)}`)
                                }
                                sx={{
                                  flex: 1,
                                  minWidth: 0,
                                  gap: 1,
                                  justifyContent: 'flex-start',
                                  textAlign: 'left',
                                  borderRadius: 1.5,
                                }}
                              >
                                <RecipeThumbnail
                                  imageUrl={entry.recipe.imageUrl}
                                  videoUrl={entry.recipe.videoUrl}
                                  alt={entry.recipe.title}
                                  size={44}
                                />
                                <Box sx={{ minWidth: 0 }}>
                                  <Typography variant="body2" sx={{ fontWeight: 600 }} noWrap>
                                    {entry.recipe.title}
                                  </Typography>
                                  {entry.time ? (
                                    <Typography variant="caption" sx={{ color: 'warning.main' }}>
                                      {entry.time}
                                    </Typography>
                                  ) : null}
                                </Box>
                              </ButtonBase>
                              <Tooltip title={t('planner.calendarAction')}>
                                <span>
                                  <IconButton
                                    size="small"
                                    aria-label={t('planner.calendarAria', {
                                      title: entry.recipe.title,
                                    })}
                                    onClick={() => openInGoogleCalendar(entry)}
                                    disabled={!online}
                                  >
                                    <EventAvailableIcon fontSize="small" />
                                  </IconButton>
                                </span>
                              </Tooltip>
                              <IconButton
                                size="small"
                                aria-label={t('planner.removeAria', {
                                  title: entry.recipe.title,
                                })}
                                onClick={() => handleRemove(entry)}
                                disabled={removingId !== null || !online}
                                sx={{ color: 'text.secondary', '&:hover': { color: 'error.main' } }}
                              >
                                <DeleteOutlineIcon fontSize="small" />
                              </IconButton>
                            </Box>
                          ))}
                        </Stack>
                      )}

                      <Button
                        size="small"
                        variant="outlined"
                        startIcon={<AddIcon />}
                        onClick={() => setDialogDate(day)}
                        disabled={!online}
                        sx={{ mt: 1.5, borderStyle: 'dashed', alignSelf: 'stretch' }}
                      >
                        {t('planner.addMeal')}
                      </Button>
                    </CardContent>
                  </Card>
                </Grid>
              );
            })}
          </Grid>
        )}
      </Container>

      <PlanRecipeDialog
        open={dialogDate !== null}
        choices={recipes}
        defaultDate={dialogDate ?? today}
        onClose={() => setDialogDate(null)}
        onPlanned={(title) => {
          setNotice(t('planner.added', { title }));
          void loadWeek();
        }}
      />

      <Snackbar
        open={notice !== null}
        autoHideDuration={5000}
        onClose={() => setNotice(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert severity="success" onClose={() => setNotice(null)}>
          {notice}
        </Alert>
      </Snackbar>
    </>
  );
}
