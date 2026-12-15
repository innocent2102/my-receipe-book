'use client';

import {
  Alert,
  Button,
  FormControlLabel,
  Stack,
  Switch,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';
import { useTranslation } from '../i18n/LanguageProvider';
import {
  MAX_DAILY_CALORIE_LIMIT,
  MIN_DAILY_CALORIE_LIMIT,
  isValidDailyLimit,
  useCalorieSettings,
} from '../lib/calories';
import { useOnline } from '../lib/useOnline';

type Status = { severity: 'success' | 'error'; message: string } | null;

/** Opt-in calorie tracking and the daily limit, saved on the server for the signed-in user. */
export function CalorieSettingsSection({ signedIn }: { signedIn: boolean }) {
  const { t } = useTranslation();
  const online = useOnline();
  const { settings, save } = useCalorieSettings();
  const [limit, setLimit] = useState(String(settings.dailyCalorieLimit));
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<Status>(null);

  useEffect(() => setLimit(String(settings.dailyCalorieLimit)), [settings.dailyCalorieLimit]);

  const range = { min: MIN_DAILY_CALORIE_LIMIT, max: MAX_DAILY_CALORIE_LIMIT };
  const disabled = !signedIn || !online || saving;
  const parsedLimit = /^\d+$/.test(limit.trim()) ? Number(limit.trim()) : NaN;
  const limitValid = isValidDailyLimit(parsedLimit);

  const persist = async (changes: Parameters<typeof save>[0]) => {
    setSaving(true);
    setStatus(null);
    const ok = await save(changes);
    setSaving(false);
    setStatus(
      ok
        ? { severity: 'success', message: t('settings.calories.saved') }
        : { severity: 'error', message: t('settings.calories.error') }
    );
  };

  return (
    <Stack spacing={2}>
      <Typography variant="body2" color="text.secondary">
        {t('settings.calories.help')}
      </Typography>
      <FormControlLabel
        control={
          <Switch
            checked={settings.calorieTracking}
            disabled={disabled}
            onChange={(_event, checked) => void persist({ calorieTracking: checked })}
          />
        }
        label={t('settings.calories.track')}
      />
      {settings.calorieTracking ? (
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} sx={{ alignItems: 'flex-start' }}>
          <TextField
            size="small"
            label={t('settings.calories.limit')}
            value={limit}
            disabled={disabled}
            onChange={(event) => setLimit(event.target.value)}
            error={limit.trim() !== '' && !limitValid}
            helperText={
              limit.trim() !== '' && !limitValid
                ? t('settings.calories.limitInvalid', range)
                : t('settings.calories.limitHelp', range)
            }
            inputProps={{ inputMode: 'numeric' }}
            sx={{ flex: 1 }}
          />
          <Button
            variant="contained"
            disabled={disabled || !limitValid || parsedLimit === settings.dailyCalorieLimit}
            onClick={() => void persist({ dailyCalorieLimit: parsedLimit })}
          >
            {t('settings.calories.save')}
          </Button>
        </Stack>
      ) : null}
      {signedIn && !online ? <Alert severity="info">{t('settings.calories.offline')}</Alert> : null}
      {status ? <Alert severity={status.severity}>{status.message}</Alert> : null}
    </Stack>
  );
}
