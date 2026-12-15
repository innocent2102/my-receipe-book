'use client';

import {
  Alert,
  Autocomplete,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import { useEffect, useState } from 'react';
import { useTranslation } from '../i18n/LanguageProvider';
import { mealCalories } from '../lib/calories';
import type { RecipeSummary } from './RecipeCards';

type Props = {
  open: boolean;
  /** Fixed recipe (opened from a recipe row); omit to let the user pick one. */
  recipe?: RecipeSummary;
  /** Recipes to choose from, when no fixed recipe is given. */
  choices?: RecipeSummary[];
  /** Whether the user tracks calories; servings can only be picked then. */
  calorieTracking?: boolean;
  /** Pre-selected day, `YYYY-MM-DD`. */
  defaultDate: string;
  onClose: () => void;
  onPlanned: (title: string) => void;
};

/** Mirrors `MAX_PLAN_SERVINGS` in backend/src/routes/mealPlans.ts. */
export const MAX_PLAN_SERVINGS = 50;

/**
 * Puts a recipe on a day of the meal plan, optionally at a given time. When the recipe has
 * its calories counted (and calorie tracking is on) the number of servings can be raised
 * from the default of one, so the day's calories add up.
 */
export function PlanRecipeDialog({
  open,
  recipe,
  choices,
  calorieTracking = false,
  defaultDate,
  onClose,
  onPlanned,
}: Props) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<RecipeSummary | null>(null);
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState('');
  const [servings, setServings] = useState(1);
  const [saving, setSaving] = useState(false);

  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setPicked(null);
      setDate(defaultDate);
      setTime('');
      setServings(1);
      setError(null);
    }
  }, [open, defaultDate]);

  const target = recipe ?? picked;
  const caloriesPerServing =
    calorieTracking && target ? mealCalories(target.calories) : undefined;
  const showServings = caloriesPerServing !== undefined;
  const plannedServings = showServings ? servings : 1;

  const handleSubmit = async () => {
    if (!target || !date) return;

    setSaving(true);
    setError(null);
    try {
      const res = await fetch('/api/meal-plans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipeId: target.id,
          date,
          ...(time ? { time } : {}),
          ...(plannedServings > 1 ? { servings: plannedServings } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        error?: string;
      };
      if (!res.ok || !json.success) {
        throw new Error(json.error || t('planner.saveError'));
      }
      onPlanned(target.title);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('planner.saveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle>{t('planner.dialogTitle')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          {error ? <Alert severity="error">{error}</Alert> : null}

          {recipe ? (
            <Typography variant="subtitle1">{recipe.title}</Typography>
          ) : (
            <Autocomplete
              options={choices ?? []}
              value={picked}
              onChange={(_event, value) => {
                setPicked(value);
                setServings(1);
              }}
              getOptionLabel={(option) => option.title}
              isOptionEqualToValue={(option, value) => option.id === value.id}
              renderInput={(params) => (
                <TextField {...params} label={t('planner.recipeLabel')} autoFocus />
              )}
            />
          )}

          <TextField
            type="date"
            label={t('planner.dateLabel')}
            value={date}
            onChange={(e) => setDate(e.target.value)}
            InputLabelProps={{ shrink: true }}
          />
          <TextField
            type="time"
            label={t('planner.timeLabel')}
            value={time}
            onChange={(e) => setTime(e.target.value)}
            InputLabelProps={{ shrink: true }}
            helperText={t('planner.timeHelp')}
          />
          {showServings ? (
            <Stack direction="row" sx={{ alignItems: 'center', gap: 1 }}>
              <Typography variant="body2" sx={{ flex: 1 }} id="plan-servings-label">
                {t('planner.servings.label')}
              </Typography>
              <IconButton
                size="small"
                aria-label={t('planner.servings.decrease')}
                onClick={() => setServings((value) => Math.max(1, value - 1))}
                disabled={saving || servings <= 1}
              >
                <RemoveIcon fontSize="small" />
              </IconButton>
              <Typography
                variant="subtitle1"
                aria-labelledby="plan-servings-label"
                data-testid="plan-servings"
                sx={{ minWidth: 24, textAlign: 'center', fontWeight: 600 }}
              >
                {servings}
              </Typography>
              <IconButton
                size="small"
                aria-label={t('planner.servings.increase')}
                onClick={() => setServings((value) => Math.min(MAX_PLAN_SERVINGS, value + 1))}
                disabled={saving || servings >= MAX_PLAN_SERVINGS}
              >
                <AddIcon fontSize="small" />
              </IconButton>
              <Typography variant="caption" color="text.secondary" sx={{ minWidth: 96, textAlign: 'right' }}>
                {t('planner.servings.total', { count: caloriesPerServing * servings })}
              </Typography>
            </Stack>
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          {t('common.cancel')}
        </Button>
        <Button
          variant="contained"
          onClick={handleSubmit}
          disabled={saving || !target || !date}
        >
          {t('planner.addToPlan')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
