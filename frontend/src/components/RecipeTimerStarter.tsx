'use client';

import { useState } from 'react';
import { useTranslation } from '../i18n/LanguageProvider';
import { type RecipeTimer, timerLabelFrom } from '../lib/durations';
import { startKitchenTimer } from './TimerHost';
import { TimerEditDialog } from './TimerEditDialog';

/**
 * Starting a recipe timer: the user confirms the duration first — picking a value from a
 * range such as "20–25 minutes" or adjusting it — so nothing starts by accident.
 */
export function useRecipeTimerStarter(recipe: { id: string; title: string; instructions?: string[] }) {
  const { t } = useTranslation();
  const [pending, setPending] = useState<RecipeTimer | null>(null);

  const dialog = (
    <TimerEditDialog
      open={pending !== null}
      mode="start"
      title={pending?.label ?? t('timer.startTitle')}
      initial={pending ?? undefined}
      onClose={() => setPending(null)}
      onSave={(draft) => {
        if (!pending) return;
        const instruction = recipe.instructions?.[pending.step] ?? '';
        startKitchenTimer({
          label: pending.label ?? (instruction ? timerLabelFrom(instruction) : t('timer.customLabel')),
          durationMs: draft.seconds * 1000,
          recipeId: recipe.id,
          recipeTitle: recipe.title,
          step: pending.step,
        });
        setPending(null);
      }}
    />
  );

  return { requestTimer: setPending as (timer: RecipeTimer) => void, timerDialog: dialog };
}
