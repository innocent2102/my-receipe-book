'use client';

import { Box, Button, ButtonBase, Card, Checkbox, Chip, Stack, Tooltip, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import ScheduleIcon from '@mui/icons-material/Schedule';
import BoltIcon from '@mui/icons-material/BoltOutlined';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutline';
import RestaurantIcon from '@mui/icons-material/Restaurant';
import AddPhotoIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import type { ReactNode } from 'react';
import { useTranslation } from '../i18n/LanguageProvider';
import { capitalize } from '../lib/text';
import { recipeCoverUrl } from '../lib/recipeImage';

export type RecipeSummary = {
  id: string;
  title: string;
  description?: string;
  ingredients?: { name?: string; amount?: number; unit?: string }[];
  instructions?: string[];
  prepTime?: number;
  cookTime?: number;
  servings?: number;
  /** Kilocalories of one serving. */
  calories?: number;
  tags?: string[];
  imageUrl?: string;
  videoUrl?: string;
  sourceUrl?: string;
};

/** Comma-separated ingredient names, used to search the recipe list. */
export const ingredientNames = (recipe: RecipeSummary) =>
  (recipe.ingredients ?? [])
    .map((ing) => ing.name?.trim())
    .filter((name): name is string => Boolean(name))
    .join(', ');

const totalMinutes = (recipe: RecipeSummary) =>
  recipe.prepTime != null || recipe.cookTime != null
    ? (recipe.prepTime ?? 0) + (recipe.cookTime ?? 0)
    : null;

const clamp = (lines: number) => ({
  display: '-webkit-box',
  WebkitLineClamp: lines,
  WebkitBoxOrient: 'vertical' as const,
  overflow: 'hidden',
});

/** The "Add photo" call to action laid over a photo placeholder. */
export const addPhotoButtonSx = {
  borderRadius: 2,
  px: 2,
  py: 0.75,
  fontWeight: 600,
  textTransform: 'none',
  boxShadow: 'none',
  '&:hover': { boxShadow: 'none' },
} as const;

/** Frosted dark chips laid over the cover photo (tags, servings). */
const overlayChipsSx = {
  '& .MuiChip-root': { backdropFilter: 'blur(8px)' },
  '& .MuiChip-root:not(.MuiChip-colorWarning)': {
    bgcolor: 'rgba(18, 20, 23, 0.7)',
    color: '#f9fafb',
    '& .MuiChip-icon': { color: '#f9fafb' },
  },
  '& .MuiChip-clickable:hover, & .MuiChip-clickable.Mui-focusVisible': {
    bgcolor: 'rgba(18, 20, 23, 0.9)',
  },
} as const;

type Props = {
  recipes: RecipeSummary[];
  onOpen: (recipe: RecipeSummary) => void;
  renderActions: (recipe: RecipeSummary) => ReactNode;
  /** When set, the grid is in selection mode: clicking a card toggles it instead of opening it. */
  onToggleSelect?: (recipe: RecipeSummary) => void;
  selectedIds?: ReadonlySet<string>;
  /** When set, cards without a photo offer a quick "Add photo" button. */
  onAddImage?: (recipe: RecipeSummary) => void;
  /** When set, the tag chips on a card are buttons that filter the list by that tag. */
  onTagClick?: (tag: string) => void;
  /** Shows each recipe's calories per serving as a (non-clickable) chip next to its tags. */
  showCalories?: boolean;
};

/** Shared recipe card grid, used by the recipe list. */
export function RecipeCards({
  recipes,
  onOpen,
  renderActions,
  onToggleSelect,
  selectedIds,
  onAddImage,
  onTagClick,
  showCalories = false,
}: Props) {
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 2,
        // minmax(0, 1fr) keeps long text from widening a column. In the single phone column each tile
        // is only as tall as its content; side by side, tiles in a row share the height of the tallest.
        gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' },
        alignItems: { xs: 'start', sm: 'stretch' },
      }}
    >
      {recipes.map((recipe) => (
        <RecipeCard
          key={recipe.id}
          recipe={recipe}
          onOpen={() => onOpen(recipe)}
          actions={onToggleSelect ? null : renderActions(recipe)}
          onAddImage={onToggleSelect || !onAddImage ? undefined : () => onAddImage(recipe)}
          onTagClick={onToggleSelect ? undefined : onTagClick}
          showCalories={showCalories}
          selection={
            onToggleSelect
              ? { selected: selectedIds?.has(recipe.id) ?? false, onToggle: () => onToggleSelect(recipe) }
              : undefined
          }
        />
      ))}
    </Box>
  );
}

function RecipeCard({
  recipe,
  onOpen,
  actions,
  selection,
  onAddImage,
  onTagClick,
  showCalories,
}: {
  recipe: RecipeSummary;
  onOpen: () => void;
  actions: ReactNode;
  onAddImage?: () => void;
  onTagClick?: (tag: string) => void;
  showCalories?: boolean;
  selection?: { selected: boolean; onToggle: () => void };
}) {
  const { t } = useTranslation();
  const minutes = totalMinutes(recipe);
  const coverUrl = recipeCoverUrl(recipe);
  const hasImage = coverUrl !== undefined;
  const tags = recipe.tags ?? [];
  const calories = showCalories && recipe.calories != null ? recipe.calories : null;

  const timeTitle = [
    recipe.prepTime != null ? t('recipes.chip.prep', { minutes: recipe.prepTime }) : null,
    recipe.cookTime != null ? t('recipes.chip.cook', { minutes: recipe.cookTime }) : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const metaBadges = (
    <>
      {minutes != null ? (
        <Chip
          size="small"
          color="warning"
          icon={<ScheduleIcon />}
          label={t('recipes.chip.time', { minutes })}
          title={timeTitle}
        />
      ) : null}
      {recipe.servings != null ? (
        <Chip
          size="small"
          icon={<PeopleOutlineIcon />}
          label={t('recipes.chip.portions', { count: recipe.servings })}
        />
      ) : null}
    </>
  );

  return (
    <Card
      component="article"
      sx={{
        display: 'flex',
        flexDirection: 'column',
        position: 'relative',
        ...(selection?.selected
          ? { outline: 2, outlineStyle: 'solid', outlineColor: 'primary.main', outlineOffset: -2 }
          : null),
      }}
    >
      {selection ? (
        <Checkbox
          checked={selection.selected}
          onChange={selection.onToggle}
          inputProps={{ 'aria-label': t('recipes.select.itemAria', { title: recipe.title }) }}
          sx={{
            position: 'absolute',
            top: 8,
            right: 8,
            zIndex: 1,
            p: 0.5,
            borderRadius: 1.5,
            bgcolor: 'background.paper',
            '&:hover': { bgcolor: 'background.paper' },
          }}
        />
      ) : null}
      <ButtonBase
        onClick={selection ? selection.onToggle : onOpen}
        tabIndex={selection ? -1 : undefined}
        sx={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'stretch',
          justifyContent: 'flex-start',
          flexGrow: 1,
          textAlign: 'left',
          width: '100%',
          '&:hover .recipe-card-title': { color: 'primary.main' },
          '&.Mui-focusVisible': { outline: 2, outlineColor: 'primary.main', outlineOffset: -2 },
        }}
      >
        <Box sx={{ p: 1.5, pb: 0 }}>
          <Box
            sx={{
              position: 'relative',
              aspectRatio: '16 / 9',
              borderRadius: 2,
              overflow: 'hidden',
            }}
          >
            {hasImage ? (
              <Box
                component="img"
                src={coverUrl}
                alt={recipe.title}
                loading="lazy"
                sx={{ display: 'block', width: '100%', height: '100%', objectFit: 'cover' }}
              />
            ) : (
              <Box
                data-testid="recipe-cover-placeholder"
                sx={{
                  width: '100%',
                  height: '100%',
                  bgcolor: (theme) => alpha(theme.palette.primary.main, 0.1),
                  color: 'primary.main',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {onAddImage ? null : <RestaurantIcon sx={{ fontSize: 48, opacity: 0.6 }} />}
              </Box>
            )}
            <Box
              sx={{
                position: 'absolute',
                inset: 0,
                background: hasImage
                  ? 'linear-gradient(180deg, rgba(0,0,0,0.35) 0%, rgba(0,0,0,0) 35%, rgba(0,0,0,0) 55%, rgba(0,0,0,0.6) 100%)'
                  : undefined,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'flex-end',
                p: 1.25,
                ...overlayChipsSx,
              }}
            >
              <Stack direction="row" spacing={0.75}>
                {metaBadges}
              </Stack>
            </Box>
          </Box>
        </Box>

        <Box sx={{ p: 2, pb: 1.5 }}>
          <Box sx={{ minWidth: 0 }}>
            <Typography
              className="recipe-card-title"
              variant="h6"
              component="h2"
              sx={{ ...clamp(2), transition: 'color 150ms' }}
            >
              {recipe.title}
            </Typography>
            {recipe.description ? (
              <Tooltip title={recipe.description} placement="bottom-start" enterDelay={400}>
                <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75, ...clamp(3) }}>
                  {recipe.description}
                </Typography>
              </Tooltip>
            ) : null}
          </Box>
        </Box>
      </ButtonBase>

      {tags.length > 0 || calories != null ? (
        // A sibling of the card button so the tag chips can be buttons themselves.
        <Stack
          direction="row"
          spacing={0.75}
          useFlexGap
          flexWrap="wrap"
          sx={{
            position: 'absolute',
            top: 12,
            left: 12,
            right: 12,
            p: 1.25,
            pointerEvents: 'none',
            ...overlayChipsSx,
          }}
        >
          {tags.slice(0, 3).map((tag) =>
            onTagClick ? (
              <Chip
                key={tag}
                size="small"
                label={capitalize(tag)}
                onClick={() => onTagClick(tag)}
                aria-label={t('recipes.tagFilter.showAria', { tag: capitalize(tag) })}
                sx={{ pointerEvents: 'auto' }}
              />
            ) : (
              <Chip key={tag} size="small" label={capitalize(tag)} />
            )
          )}
          {calories != null ? (
            // Looks like a tag but is information only, so clicks fall through to the card.
            <Chip
              size="small"
              icon={<BoltIcon />}
              label={t('calories.kcal', { count: calories })}
              title={t('calories.perServing', { count: calories })}
              data-testid="recipe-calories-chip"
            />
          ) : null}
        </Stack>
      ) : null}

      {onAddImage && !hasImage ? (
        // A sibling of the card button (buttons cannot be nested), laid over the placeholder.
        <Box
          sx={{
            position: 'absolute',
            top: 12,
            left: 12,
            right: 12,
            aspectRatio: '16 / 9',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            pointerEvents: 'none',
          }}
        >
          <Button
            variant="contained"
            startIcon={<AddPhotoIcon />}
            onClick={onAddImage}
            aria-label={t('imageSearch.addPhotoFor', { title: recipe.title })}
            sx={{ ...addPhotoButtonSx, pointerEvents: 'auto' }}
          >
            {t('imageSearch.addPhoto')}
          </Button>
        </Box>
      ) : null}

      {actions == null ? null : (
        <Stack
          direction="row"
          spacing={1}
          justifyContent="flex-end"
          alignItems="center"
          sx={{
            px: 2,
            pb: 2,
            pt: 0.5,
            mt: 'auto',
            '& .MuiIconButton-root': {
              width: 38,
              height: 38,
              bgcolor: 'background.elevated',
              '&:hover': { bgcolor: 'action.selected' },
            },
            '& .MuiIconButton-edgeEnd': { mr: 0 },
            '& .MuiSvgIcon-root': { fontSize: 20 },
          }}
        >
          {actions}
        </Stack>
      )}
    </Card>
  );
}
