'use client';

import {
  Alert,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
} from '@mui/material';
import { useEffect, useState } from 'react';
import { flushQueue, mergeKey, queueAdditions } from '../lib/groceryOffline';
import { useTranslation } from '../i18n/LanguageProvider';
import { capitalize } from '../lib/text';

export type GroceryCandidate = {
  id: string;
  name: string;
  amount: number;
  unit: string;
  /** Recipe the line comes from; unset when it combines several recipes. */
  recipeId?: string;
  /** Titles of the recipes the line was combined from. */
  sources?: string[];
};

type CandidateRecipe = {
  id: string;
  ingredients?: { name?: string; amount?: number; unit?: string }[];
};

/** Named ingredients of a recipe, shaped for this dialog. */
export const groceryCandidates = (recipe: CandidateRecipe): GroceryCandidate[] =>
  (recipe.ingredients ?? [])
    .map((ing, index) => ({
      id: `${recipe.id}-${index}`,
      name: ing.name?.trim() ?? '',
      amount: ing.amount ?? 0,
      unit: ing.unit?.trim() ?? '',
    }))
    .filter((ing) => ing.name !== '');

// avoids 0.1 + 0.2 = 0.30000000000000004 when amounts are added up
const roundAmount = (amount: number) => Math.round(amount * 1000) / 1000;

/**
 * Ingredients of several recipes (e.g. a whole planned day) as one list: the same ingredient
 * in the same unit becomes one line with the amounts added up, like on the shopping list.
 */
export const combinedGroceryCandidates = (
  recipes: (CandidateRecipe & { title: string })[]
): GroceryCandidate[] => {
  const byKey = new Map<string, GroceryCandidate>();
  for (const recipe of recipes) {
    for (const candidate of groceryCandidates(recipe)) {
      const key = mergeKey(candidate.name, candidate.unit);
      const existing = byKey.get(key);
      if (existing) {
        existing.amount = roundAmount(existing.amount + candidate.amount);
        if (existing.recipeId !== recipe.id) existing.recipeId = undefined;
        if (!existing.sources?.includes(recipe.title)) {
          existing.sources = [...(existing.sources ?? []), recipe.title];
        }
      } else {
        byKey.set(key, { ...candidate, id: key, recipeId: recipe.id, sources: [recipe.title] });
      }
    }
  }
  return [...byKey.values()];
};

type Props = {
  open: boolean;
  /** Overrides the default dialog title. */
  title?: string;
  recipeId?: string;
  ingredients: GroceryCandidate[];
  onClose: () => void;
  onAdded: (count: number) => void;
};

function describe(ingredient: GroceryCandidate) {
  const amount = [ingredient.amount || '', ingredient.unit]
    .map((part) => String(part).trim())
    .filter((part) => part !== '')
    .join(' ');
  return [amount, ingredient.sources?.join(', ') ?? '']
    .filter((part) => part !== '')
    .join(' · ');
}

/** Lets the user pick which recipe ingredients land on the shopping list. */
export function AddToGroceryDialog({ open, title, recipeId, ingredients, onClose, onAdded }: Props) {
  const { t } = useTranslation();
  const [selected, setSelected] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setSelected(ingredients.map((ingredient) => ingredient.id));
      setError(null);
    }
  }, [open, ingredients]);

  const toggle = (id: string) =>
    setSelected((prev) =>
      prev.includes(id) ? prev.filter((value) => value !== id) : [...prev, id]
    );

  const handleSubmit = async () => {
    const picked = ingredients.filter((ingredient) => selected.includes(ingredient.id));
    if (picked.length === 0) return;

    setSaving(true);
    setError(null);
    try {
      // Queued locally first, so this works in a shop with no connection.
      const added = queueAdditions(
        picked.map((ingredient) => ({
          name: ingredient.name,
          amount: ingredient.amount,
          unit: ingredient.unit,
          recipeId: ingredient.recipeId ?? recipeId,
        }))
      );
      await flushQueue().catch(() => undefined);
      onAdded(added);
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : t('grocery.saveError'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{title ?? t('grocery.dialogTitle')}</DialogTitle>
      <DialogContent dividers>
        <DialogContentText sx={{ mb: 1 }}>{t('grocery.dialogBody')}</DialogContentText>

        {error && (
          <Alert severity="error" sx={{ mb: 2 }}>
            {error}
          </Alert>
        )}

        <Stack direction="row" spacing={1} sx={{ mb: 1 }}>
          <Button
            size="small"
            onClick={() => setSelected(ingredients.map((ingredient) => ingredient.id))}
          >
            {t('grocery.selectAll')}
          </Button>
          <Button size="small" onClick={() => setSelected([])}>
            {t('grocery.clearSelection')}
          </Button>
        </Stack>

        <List disablePadding>
          {ingredients.map((ingredient) => (
            <ListItem key={ingredient.id} disablePadding>
              <ListItemButton dense onClick={() => toggle(ingredient.id)}>
                <ListItemIcon sx={{ minWidth: 42 }}>
                  <Checkbox
                    edge="start"
                    checked={selected.includes(ingredient.id)}
                    tabIndex={-1}
                    disableRipple
                  />
                </ListItemIcon>
                <ListItemText primary={capitalize(ingredient.name)} secondary={describe(ingredient) || null} />
              </ListItemButton>
            </ListItem>
          ))}
        </List>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} disabled={saving}>
          {t('common.cancel')}
        </Button>
        <Button
          variant="contained"
          onClick={handleSubmit}
          disabled={saving || selected.length === 0}
        >
          {t('common.add')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
