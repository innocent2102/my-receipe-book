'use client';

import { useEffect, useState } from 'react';
import {
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import { useTranslation } from '../i18n/LanguageProvider';
import { MAX_TIMER_SECONDS, formatDuration } from '../lib/durations';

export type DurationParts = { h: string; m: string; s: string };

export const toDurationParts = (seconds: number | undefined): DurationParts => {
  if (!seconds) return { h: '', m: '', s: '' };
  return {
    h: seconds >= 3600 ? String(Math.floor(seconds / 3600)) : '',
    m: seconds % 3600 >= 60 ? String(Math.floor((seconds % 3600) / 60)) : '',
    s: seconds % 60 ? String(seconds % 60) : '',
  };
};

export const toSeconds = (parts: DurationParts): number => {
  const read = (value: string) => {
    const parsed = Number(value.replace(',', '.'));
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  };
  return Math.round(read(parts.h) * 3600 + read(parts.m) * 60 + read(parts.s));
};

/** Hours, minutes and seconds fields for one duration. */
export function DurationInput({
  label,
  value,
  onChange,
  autoFocus = false,
}: {
  label: string;
  value: DurationParts;
  onChange: (value: DurationParts) => void;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation();
  const field = (key: keyof DurationParts, name: string, focus = false) => (
    <TextField
      size="small"
      type="number"
      label={name}
      value={value[key]}
      autoFocus={focus}
      onChange={(event) => onChange({ ...value, [key]: event.target.value })}
      inputProps={{ min: 0, inputMode: 'numeric', 'aria-label': `${label}: ${name}` }}
      sx={{ flex: 1, minWidth: 0 }}
    />
  );
  return (
    <Box role="group" aria-label={label}>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        {label}
      </Typography>
      <Stack direction="row" spacing={1}>
        {field('h', t('timer.hours'))}
        {field('m', t('timer.minutes'), autoFocus)}
        {field('s', t('timer.seconds'))}
      </Stack>
    </Box>
  );
}

export type TimerDraft = { seconds: number; maxSeconds?: number; label?: string };

/**
 * Edits a timer. In `define` mode (recipe form) the user sets the duration, an optional
 * upper bound for ranges and a name; in `start` mode (before a countdown starts) the user
 * picks a value from a range or adjusts the suggested duration.
 */
export function TimerEditDialog({
  open,
  mode,
  title,
  initial,
  onClose,
  onSave,
}: {
  open: boolean;
  mode: 'define' | 'start';
  title: string;
  initial?: TimerDraft;
  onClose: () => void;
  onSave: (timer: TimerDraft) => void;
}) {
  const { t } = useTranslation();
  const [duration, setDuration] = useState<DurationParts>(toDurationParts(initial?.seconds));
  const [upTo, setUpTo] = useState<DurationParts>(toDurationParts(initial?.maxSeconds));
  const [label, setLabel] = useState(initial?.label ?? '');

  useEffect(() => {
    if (!open) return;
    setDuration(toDurationParts(initial?.seconds));
    setUpTo(toDurationParts(initial?.maxSeconds));
    setLabel(initial?.label ?? '');
  }, [open, initial?.seconds, initial?.maxSeconds, initial?.label]);

  const seconds = toSeconds(duration);
  const maxSeconds = toSeconds(upTo);
  const valid = seconds > 0 && seconds <= MAX_TIMER_SECONDS && maxSeconds <= MAX_TIMER_SECONDS;
  const choices =
    mode === 'start' && initial?.maxSeconds
      ? [...new Set([initial.seconds, Math.round((initial.seconds + initial.maxSeconds) / 2), initial.maxSeconds])]
      : [];

  const save = () => {
    if (!valid) return;
    onSave({
      seconds,
      ...(mode === 'define' && maxSeconds > seconds ? { maxSeconds } : {}),
      ...(label.trim() ? { label: label.trim() } : {}),
    });
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs" sx={{ zIndex: (theme) => theme.zIndex.modal + 2 }}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          // React bubbles events through portals: keep the recipe form from submitting.
          event.stopPropagation();
          save();
        }}
      >
        <DialogTitle>{title}</DialogTitle>
        <DialogContent>
          <Stack spacing={2.5} sx={{ pt: 1 }}>
            {choices.length > 1 ? (
              <Box>
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  {t('timer.pickFromRange')}
                </Typography>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  {choices.map((choice) => (
                    <Chip
                      key={choice}
                      label={formatDuration(choice)}
                      color={choice === seconds ? 'primary' : 'default'}
                      onClick={() => setDuration(toDurationParts(choice))}
                    />
                  ))}
                </Stack>
              </Box>
            ) : null}
            <DurationInput label={t('timer.duration')} value={duration} onChange={setDuration} autoFocus />
            {mode === 'define' ? (
              <>
                <DurationInput label={t('timer.upTo')} value={upTo} onChange={setUpTo} />
                <TextField
                  size="small"
                  label={t('timer.label')}
                  value={label}
                  onChange={(event) => setLabel(event.target.value)}
                  inputProps={{ maxLength: 100 }}
                />
              </>
            ) : null}
            {!valid && (duration.h || duration.m || duration.s) ? (
              <Typography variant="body2" color="error">
                {t('timer.invalid')}
              </Typography>
            ) : null}
          </Stack>
        </DialogContent>
        <DialogActions>
          <Button onClick={onClose}>{t('common.cancel')}</Button>
          <Button type="submit" variant="contained" disabled={!valid}>
            {mode === 'start' ? t('timer.start') : t('timer.save')}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
}
