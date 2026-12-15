'use client';

import { Box, Button, ButtonBase, Chip, IconButton, Link, Paper, Rating, Stack, Typography, alpha } from '@mui/material';
import AddPhotoIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import CheckIcon from '@mui/icons-material/Check';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import ScheduleIcon from '@mui/icons-material/Schedule';
import LocalFireDepartmentIcon from '@mui/icons-material/LocalFireDepartmentOutlined';
import TimerIcon from '@mui/icons-material/TimerOutlined';
import RestaurantIcon from '@mui/icons-material/RestaurantOutlined';
import RestaurantMenuIcon from '@mui/icons-material/RestaurantMenu';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import BoltIcon from '@mui/icons-material/BoltOutlined';
import NextLink from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { isYouTubeUrl, youTubeEmbedUrl } from '../lib/youtube';
import { recipeCoverUrl } from '../lib/recipeImage';
import { addPhotoButtonSx } from './RecipeCards';
import { useTranslation } from '../i18n/LanguageProvider';
import { capitalize } from '../lib/text';
import { formatIngredientAmount, isConvertibleUnit } from '../lib/measurement';
import { useDisplaySystem } from '../lib/measurementPreference';
import { MeasurementSystemToggle } from './MeasurementSystemToggle';
import { type RecipeTimer, recipeTimers } from '../lib/durations';
import { InstructionText } from './InstructionText';

export type RecipeViewIngredient = {
  id?: string;
  name: string;
  amount: number;
  unit: string;
};

export type RecipeViewData = {
  id: string;
  title: string;
  description?: string;
  ingredients?: RecipeViewIngredient[];
  instructions?: string[];
  prepTime?: number;
  cookTime?: number;
  servings?: number;
  calories?: number;
  timers?: RecipeTimer[];
  /** The owner's rating and notes; never part of a shared recipe. */
  rating?: number;
  notes?: string;
  tags?: string[];
  videoUrl?: string;
  sourceUrl?: string;
  sourceName?: string;
  imageUrl?: string;
  servedWith?: ({ recipeId: string; title: string } | { url: string; title: string })[];
};

const sectionTitleSx = { fontWeight: 700, mb: 0.5 } as const;

/**
 * Recipe body shared by the detail page and public share links. Ticking off
 * ingredients and steps is a cooking aid only, kept in local state. `onAddImage` (owner
 * only) turns the missing photo into a quick "Add photo" prompt. `recipeHref` makes
 * "serve with" recipes clickable; share links leave it out, as the viewer cannot open
 * the owner's other recipes.
 */
export function RecipeView({
  recipe,
  actions,
  onAddImage,
  recipeHref,
  showCalories = false,
  onStartTimer,
}: {
  recipe: RecipeViewData;
  actions?: ReactNode;
  onAddImage?: () => void;
  recipeHref?: (id: string) => string;
  /** Only for owners who track calories; everyone else never sees them. */
  showCalories?: boolean;
  /** Turns the durations in the steps into timer buttons. */
  onStartTimer?: (timer: RecipeTimer) => void;
}) {
  const { locale, t, tPlural } = useTranslation();
  const [readyIngredients, setReadyIngredients] = useState<Set<number>>(new Set());
  const [doneSteps, setDoneSteps] = useState<Set<number>>(new Set());
  const [selectedServings, setSelectedServings] = useState<number | null>(null);
  const baseServings = recipe.servings;

  useEffect(() => {
    setSelectedServings(null);
  }, [recipe.id, baseServings]);

  useEffect(() => {
    setReadyIngredients(new Set());
    setDoneSteps(new Set());
  }, [recipe.id]);

  const toggle = (setter: typeof setDoneSteps, index: number) =>
    setter((prev) => {
      const next = new Set(prev);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });

  const totalTime =
    recipe.prepTime != null || recipe.cookTime != null
      ? (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0)
      : null;
  const ingredients = recipe.ingredients ?? [];
  const canScale = baseServings != null && Number.isSafeInteger(baseServings) && baseServings > 0;
  const servingCount = canScale ? selectedServings ?? baseServings : null;
  const scale = servingCount != null && baseServings != null ? servingCount / baseServings : 1;
  const [displaySystem] = useDisplaySystem();
  const hasConvertibleAmounts = ingredients.some((ing) => ing.amount > 0 && isConvertibleUnit(ing.unit));
  const changeServings = (offset: number) => {
    if (baseServings == null) return;
    setSelectedServings((selected) =>
      Math.max(1, Math.min(Number.MAX_SAFE_INTEGER, (selected ?? baseServings) + offset))
    );
  };
  // Steps keep their position in `instructions`, which is what timers point at.
  const instructionSteps = (recipe.instructions ?? [])
    .map((text, position) => ({ text, position }))
    .filter((step) => step.text.trim() !== '');
  const timers = onStartTimer ? recipeTimers(recipe) : [];
  const videoEmbedUrl = recipe.videoUrl ? youTubeEmbedUrl(recipe.videoUrl) : null;
  const coverUrl = recipeCoverUrl(recipe);
  const hasImage = coverUrl !== undefined;
  const servedWith = recipe.servedWith ?? [];

  const stats = [
    recipe.prepTime != null
      ? { key: 'prep', icon: <TimerIcon />, label: t('detail.stat.prep'), value: t('detail.minutes', { minutes: recipe.prepTime }) }
      : null,
    recipe.cookTime != null
      ? { key: 'cook', icon: <LocalFireDepartmentIcon />, label: t('detail.stat.cook'), value: t('detail.minutes', { minutes: recipe.cookTime }) }
      : null,
    totalTime != null
      ? { key: 'total', icon: <ScheduleIcon />, label: t('detail.stat.total'), value: t('detail.minutes', { minutes: totalTime }) }
      : null,
    recipe.servings != null && (!canScale || ingredients.length === 0)
      ? { key: 'servings', icon: <RestaurantIcon />, label: t('detail.stat.servings'), value: String(recipe.servings) }
      : null,
    showCalories && recipe.calories != null
      ? { key: 'calories', icon: <BoltIcon />, label: t('detail.stat.calories'), value: t('calories.perServing', { count: recipe.calories }) }
      : null,
  ].filter((stat): stat is NonNullable<typeof stat> => stat !== null);

  return (
    <Stack spacing={3}>
      {hasImage ? (
        <Box
          sx={{
            position: 'relative',
            borderRadius: 4,
            overflow: 'hidden',
            aspectRatio: { xs: '4 / 3', sm: '16 / 9' },
            maxHeight: 420,
            bgcolor: 'background.elevated',
          }}
        >
          <Box
            component="img"
            src={coverUrl}
            alt={recipe.title}
            sx={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
          />
          <Box
            sx={{
              position: 'absolute',
              inset: 0,
              background: 'linear-gradient(to top, rgba(0,0,0,0.55), transparent 50%)',
            }}
          />
        </Box>
      ) : onAddImage ? (
        <Box
          data-testid="recipe-image-placeholder"
          sx={{
            borderRadius: 4,
            py: 4,
            px: 2,
            bgcolor: (theme) => alpha(theme.palette.primary.main, 0.08),
            color: 'primary.main',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            gap: 1.5,
          }}
        >
          <Button variant="contained" startIcon={<AddPhotoIcon />} onClick={onAddImage} sx={addPhotoButtonSx}>
            {t('imageSearch.addPhoto')}
          </Button>
        </Box>
      ) : null}

      <Box>
        <Typography
          variant="h4"
          component="h1"
          sx={{ fontWeight: 800, letterSpacing: '-0.02em', fontSize: { xs: '1.75rem', sm: '2.25rem' } }}
        >
          {recipe.title}
        </Typography>
        {recipe.description ? (
          <Typography variant="body1" color="text.secondary" sx={{ mt: 1 }}>
            {recipe.description}
          </Typography>
        ) : null}
        {recipe.rating ? (
          <Rating
            value={recipe.rating}
            readOnly
            sx={{ mt: 1 }}
            aria-label={t('detail.ratingAria', { rating: recipe.rating })}
          />
        ) : null}
      </Box>

      {stats.length > 0 ? (
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: 'repeat(2, 1fr)', sm: `repeat(${stats.length}, 1fr)` },
            gap: 1.5,
          }}
        >
          {stats.map((stat) => (
            <Paper key={stat.key} sx={{ p: 1.5, textAlign: 'center', borderRadius: 3 }}>
              <Box sx={{ color: 'primary.main', display: 'flex', justifyContent: 'center' }}>
                {stat.icon}
              </Box>
              <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                {stat.value}
              </Typography>
              <Typography
                variant="caption"
                color="text.secondary"
                sx={{ textTransform: 'uppercase', letterSpacing: 0.8, fontWeight: 600 }}
              >
                {stat.label}
              </Typography>
            </Paper>
          ))}
        </Box>
      ) : null}

      {actions ? <Box>{actions}</Box> : null}

      {videoEmbedUrl ? (
        <Box>
          <Typography variant="h6" component="h2" sx={sectionTitleSx} gutterBottom>
            {t('detail.video')}
          </Typography>
          <Box
            sx={{
              position: 'relative',
              width: '100%',
              pt: '56.25%',
              borderRadius: 3,
              overflow: 'hidden',
            }}
          >
            <Box
              component="iframe"
              src={videoEmbedUrl}
              title={t('detail.video')}
              allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              sx={{ position: 'absolute', inset: 0, width: '100%', height: '100%', border: 0 }}
            />
          </Box>
        </Box>
      ) : null}

      <Box>
        <Stack direction="row" alignItems="center" justifyContent="space-between" flexWrap="wrap" useFlexGap gap={1} sx={{ mb: 1.5 }}>
          <Box>
            <Typography variant="h6" component="h2" sx={sectionTitleSx}>
              {t('detail.ingredients')}
            </Typography>
            {ingredients.length > 0 ? (
              <Typography variant="body2" color="text.secondary">
                {tPlural('detail.ingredientCount', ingredients.length, { count: ingredients.length })}
              </Typography>
            ) : null}
          </Box>
          <Stack direction="row" alignItems="center" flexWrap="wrap" useFlexGap gap={1}>
            {hasConvertibleAmounts ? <MeasurementSystemToggle /> : null}
            {servingCount != null && ingredients.length > 0 ? (
              <Paper
                role="group"
                aria-label={t('detail.stat.servings')}
                sx={{ display: 'flex', alignItems: 'center', gap: 1, borderRadius: 6, p: 0.5 }}
              >
                <IconButton
                  aria-label={t('detail.decreaseServings')}
                  disabled={servingCount <= 1}
                  onClick={() => changeServings(-1)}
                >
                  <RemoveIcon />
                </IconButton>
                <Typography component="output" variant="body2" sx={{ fontWeight: 700 }}>
                  {tPlural('detail.servingCount', servingCount, { count: servingCount.toLocaleString(locale) })}
                </Typography>
                <IconButton
                  aria-label={t('detail.increaseServings')}
                  disabled={servingCount >= Number.MAX_SAFE_INTEGER}
                  onClick={() => changeServings(1)}
                >
                  <AddIcon />
                </IconButton>
              </Paper>
            ) : null}
          </Stack>
        </Stack>
        {ingredients.length > 0 ? (
          <Paper sx={{ overflow: 'hidden' }}>
            {ingredients.map((ing, index) => {
              const ready = readyIngredients.has(index);
              const amount = formatIngredientAmount(
                { amount: ing.amount ? ing.amount * scale : 0, unit: ing.unit },
                displaySystem,
                locale,
                t
              );
              return (
                <ButtonBase
                  key={ing.id ?? `${ing.name}-${index}`}
                  role="checkbox"
                  aria-checked={ready}
                  aria-label={t('detail.ingredientTickAria', { name: capitalize(ing.name) })}
                  onClick={() => toggle(setReadyIngredients, index)}
                  sx={{
                    width: '100%',
                    justifyContent: 'flex-start',
                    textAlign: 'left',
                    gap: 1.5,
                    px: 2,
                    py: 1.5,
                    borderTop: index === 0 ? 0 : 1,
                    borderColor: 'divider',
                  }}
                >
                  {ready ? (
                    <CheckCircleIcon color="secondary" />
                  ) : (
                    <RadioButtonUncheckedIcon sx={{ color: 'text.disabled' }} />
                  )}
                  <Typography
                    sx={{
                      flex: 1,
                      minWidth: 0,
                      fontWeight: 500,
                      textDecoration: ready ? 'line-through' : 'none',
                      color: ready ? 'text.secondary' : 'text.primary',
                    }}
                  >
                    {capitalize(ing.name)}
                  </Typography>
                  {amount ? (
                    <Typography
                      variant="body2"
                      sx={{ color: 'warning.main', fontWeight: 600, whiteSpace: 'nowrap' }}
                    >
                      {amount}
                    </Typography>
                  ) : null}
                </ButtonBase>
              );
            })}
          </Paper>
        ) : (
          <Typography variant="body2" color="text.secondary">
            {t('detail.noIngredients')}
          </Typography>
        )}
      </Box>

      {instructionSteps.length > 0 ? (
        <Box>
          <Typography variant="h6" component="h2" sx={sectionTitleSx}>
            {t('detail.instructions')}
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            {tPlural('detail.stepCount', instructionSteps.length, { count: instructionSteps.length })}
          </Typography>
          <Stack component="ol" spacing={1.5} sx={{ p: 0, m: 0, listStyle: 'none' }}>
            {instructionSteps.map((step, index) => {
              const done = doneSteps.has(index);
              return (
                <Paper
                  component="li"
                  key={index}
                  sx={{
                    p: 2,
                    display: 'flex',
                    gap: 2,
                    alignItems: 'flex-start',
                    opacity: done ? 0.6 : 1,
                    transition: 'opacity 0.2s',
                  }}
                >
                  <Box
                    aria-hidden
                    sx={{
                      flexShrink: 0,
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      display: 'grid',
                      placeItems: 'center',
                      fontWeight: 700,
                      bgcolor: (theme) => alpha(theme.palette.primary.main, 0.15),
                      color: 'primary.main',
                    }}
                  >
                    {index + 1}
                  </Box>
                  <Typography
                    variant="body1"
                    sx={{ flex: 1, pt: 0.5, textDecoration: done ? 'line-through' : 'none' }}
                  >
                    <InstructionText
                      text={step.text}
                      timers={timers.filter((timer) => timer.step === step.position)}
                      onStartTimer={onStartTimer}
                    />
                  </Typography>
                  <ButtonBase
                    role="checkbox"
                    aria-checked={done}
                    aria-label={t('detail.stepDoneAria', { number: index + 1 })}
                    onClick={() => toggle(setDoneSteps, index)}
                    sx={{
                      flexShrink: 0,
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      border: 2,
                      borderColor: done ? 'secondary.main' : 'divider',
                      bgcolor: done ? 'secondary.main' : 'transparent',
                      color: done ? 'secondary.contrastText' : 'text.disabled',
                    }}
                  >
                    <CheckIcon fontSize="small" />
                  </ButtonBase>
                </Paper>
              );
            })}
          </Stack>
        </Box>
      ) : null}

      {recipe.notes ? (
        <Box>
          <Typography variant="h6" component="h2" sx={{ ...sectionTitleSx, mb: 1.5 }}>
            {t('detail.notes')}
          </Typography>
          <Paper sx={{ p: 2 }}>
            <Typography variant="body1" sx={{ whiteSpace: 'pre-line', overflowWrap: 'anywhere' }}>
              {recipe.notes}
            </Typography>
          </Paper>
        </Box>
      ) : null}

      {servedWith.length > 0 ? (
        <Box>
          <Typography variant="h6" component="h2" sx={{ ...sectionTitleSx, mb: 1.5 }}>
            {t('detail.servedWith')}
          </Typography>
          <Paper component="ul" sx={{ overflow: 'hidden', p: 0, m: 0, listStyle: 'none' }}>
            {servedWith.map((link, index) => {
              const external = 'url' in link;
              const href = external ? link.url : recipeHref?.(link.recipeId);
              const rowSx = {
                display: 'flex',
                alignItems: 'center',
                gap: 1.5,
                px: 2,
                py: 1.5,
                color: 'text.primary',
                textDecoration: 'none',
              } as const;
              const content = (
                <>
                  {external ? (
                    <OpenInNewIcon color="primary" />
                  ) : (
                    <RestaurantMenuIcon color="primary" />
                  )}
                  <Typography sx={{ flex: 1, minWidth: 0, fontWeight: 500, overflowWrap: 'anywhere' }}>
                    {link.title}
                  </Typography>
                  {href && !external ? <ChevronRightIcon sx={{ color: 'text.disabled' }} /> : null}
                </>
              );
              return (
                <Box
                  component="li"
                  key={external ? `url:${link.url}` : `recipe:${link.recipeId}`}
                  sx={{ borderTop: index === 0 ? 0 : 1, borderColor: 'divider' }}
                >
                  {href ? (
                    <Link
                      {...(external
                        ? { href, target: '_blank', rel: 'noopener noreferrer nofollow' }
                        : { component: NextLink, href })}
                      underline="none"
                      sx={{ ...rowSx, '&:hover': { bgcolor: 'action.hover' } }}
                    >
                      {content}
                    </Link>
                  ) : (
                    <Box sx={rowSx}>{content}</Box>
                  )}
                </Box>
              );
            })}
          </Paper>
        </Box>
      ) : null}

      {recipe.tags && recipe.tags.length > 0 ? (
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {recipe.tags.map((tag) => (
            <Chip key={tag} size="small" color="primary" label={`#${capitalize(tag)}`} />
          ))}
        </Stack>
      ) : null}

      {recipe.sourceUrl ? (
        <Typography variant="body2" color="text.secondary" sx={{ overflowWrap: 'anywhere' }}>
          {t(isYouTubeUrl(recipe.sourceUrl) ? 'recipe.sourceVideo' : 'recipe.source')}:{' '}
          <Link
            href={recipe.sourceUrl}
            target="_blank"
            rel="noopener noreferrer nofollow"
            title={t(isYouTubeUrl(recipe.sourceUrl) ? 'recipe.sourceVideoOpen' : 'recipe.sourceOpen')}
          >
            {recipe.sourceName
              ? isYouTubeUrl(recipe.sourceUrl)
                ? `${recipe.sourceName} · YouTube`
                : recipe.sourceName
              : recipe.sourceUrl}
          </Link>
        </Typography>
      ) : null}
    </Stack>
  );
}
