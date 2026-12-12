'use client';

import { Box, Button, ButtonBase, Card, Checkbox, Chip, Stack, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import ScheduleIcon from '@mui/icons-material/Schedule';
import PeopleOutlineIcon from '@mui/icons-material/PeopleOutline';
import KitchenOutlinedIcon from '@mui/icons-material/KitchenOutlined';
import RestaurantIcon from '@mui/icons-material/Restaurant';
import AddPhotoIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import type { ReactNode } from 'react';
import { useTranslation } from '../i18n/LanguageProvider';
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
  tags?: string[];
  imageUrl?: string;
  videoUrl?: string;
  sourceUrl?: string;
};

/** Comma-separated ingredient names for the compact card summary. */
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

type Props = {
  recipes: RecipeSummary[];
  onOpen: (recipe: RecipeSummary) => void;
  renderActions: (recipe: RecipeSummary) => ReactNode;
  /** When set, the grid is in selection mode: clicking a card toggles it instead of opening it. */
  onToggleSelect?: (recipe: RecipeSummary) => void;
  selectedIds?: ReadonlySet<string>;
  /** When set, cards without a photo offer a quick "Add photo" button. */
  onAddImage?: (recipe: RecipeSummary) => void;
};

/** Shared recipe card grid, used by the recipe list. */
export function RecipeCards({ recipes, onOpen, renderActions, onToggleSelect, selectedIds, onAddImage }: Props) {
  return (
    <Box
      sx={{
        display: 'grid',
        gap: 2,
        gridTemplateColumns: { xs: '1fr', sm: 'repeat(2, 1fr)', lg: 'repeat(3, 1fr)' },
        alignItems: 'start',
      }}
    >
      {recipes.map((recipe) => (
        <RecipeCard
          key={recipe.id}
          recipe={recipe}
          onOpen={() => onOpen(recipe)}
          actions={onToggleSelect ? null : renderActions(recipe)}
          onAddImage={onToggleSelect || !onAddImage ? undefined : () => onAddImage(recipe)}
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
}: {
  recipe: RecipeSummary;
  onOpen: () => void;
  actions: ReactNode;
  onAddImage?: () => void;
  selection?: { selected: boolean; onToggle: () => void };
}) {
  const { t } = useTranslation();
  const minutes = totalMinutes(recipe);
  const ingredientSummary = ingredientNames(recipe);
  const coverUrl = recipeCoverUrl(recipe);
  const hasImage = coverUrl !== undefined;
  const tags = recipe.tags ?? [];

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
          display: 'block',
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
                justifyContent: 'space-between',
                p: 1.25,
                '& .MuiChip-root': { backdropFilter: 'blur(8px)' },
                '& .MuiChip-root:not(.MuiChip-colorWarning)': {
                  bgcolor: 'rgba(18, 20, 23, 0.7)',
                  color: '#f9fafb',
                  '& .MuiChip-icon': { color: '#f9fafb' },
                },
              }}
            >
              <Stack direction="row" spacing={0.75} useFlexGap flexWrap="wrap">
                {tags.slice(0, 3).map((tag) => (
                  <Chip key={tag} size="small" label={tag} />
                ))}
              </Stack>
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
              <Typography variant="body2" color="text.secondary" sx={{ mt: 0.75, ...clamp(2) }}>
                {recipe.description}
              </Typography>
            ) : null}
          </Box>
        </Box>

        {ingredientSummary ? (
          <Box
            sx={{
              mx: 2,
              mb: 1.5,
              px: 1.5,
              py: 1,
              borderRadius: 1.5,
              bgcolor: 'background.subtle',
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              color: 'text.secondary',
            }}
          >
            <KitchenOutlinedIcon sx={{ fontSize: 18, color: 'warning.main', flexShrink: 0 }} />
            <Typography variant="caption" noWrap>
              {ingredientSummary}
            </Typography>
          </Box>
        ) : null}
      </ButtonBase>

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
