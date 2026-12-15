'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Box,
  Button,
  Divider,
  Drawer,
  Fab,
  IconButton,
  LinearProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AlarmIcon from '@mui/icons-material/Alarm';
import CloseIcon from '@mui/icons-material/Close';
import PauseIcon from '@mui/icons-material/Pause';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ReplayIcon from '@mui/icons-material/Replay';
import { useTranslation } from '../i18n/LanguageProvider';
import { formatCountdown } from '../lib/durations';
import {
  type KitchenTimer,
  type NewTimer,
  adjustTimer,
  cancelTimer,
  loadTimers,
  onTimersFinished,
  pauseTimer,
  remainingMs,
  resetTimer,
  restoreTimers,
  resumeTimer,
  setTimerPanelOpen,
  startTimer,
  subscribeTimers,
  getTimerState,
  tickTimers,
  useKitchenTimers,
} from '../lib/kitchenTimers';
import { readLocal, writeLocal } from '../lib/localDb';
import {
  notifyTimerFinished,
  playTimerSound,
  requestTimerNotifications,
  unlockTimerSound,
  vibrateForTimer,
} from '../lib/timerAlerts';
import { useLocalUserId } from '../lib/useLocalUser';
import { floatingBottom } from './AppHeader';
import { DurationInput, type DurationParts, toSeconds } from './TimerEditDialog';

const STORAGE_KEY = 'kitchenTimers';
const MINUTE = 60 * 1000;

/** Starts a countdown on the user's request, preparing sound and notifications for its end. */
export function startKitchenTimer(timer: NewTimer): string {
  unlockTimerSound();
  requestTimerNotifications();
  return startTimer(timer);
}

/** One timer with its countdown and controls. */
export function TimerRow({ timer, now }: { timer: KitchenTimer; now: number }) {
  const { t } = useTranslation();
  const left = remainingMs(timer, now);
  const progress = timer.durationMs ? 100 - (left / timer.durationMs) * 100 : 100;
  const done = timer.status === 'done';

  return (
    <Box
      role="group"
      aria-label={timer.label}
      sx={{
        p: 1.5,
        borderRadius: 2,
        border: 1,
        borderColor: done ? 'error.main' : 'divider',
        bgcolor: done ? 'error.light' : 'background.paper',
        color: done ? 'error.contrastText' : 'text.primary',
      }}
    >
      <Stack direction="row" alignItems="flex-start" spacing={1}>
        <Box sx={{ flexGrow: 1, minWidth: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600, overflowWrap: 'anywhere' }}>
            {timer.label}
          </Typography>
          {timer.recipeTitle ? (
            <Typography variant="caption" sx={{ opacity: 0.8 }} noWrap component="div">
              {timer.recipeTitle}
            </Typography>
          ) : null}
        </Box>
        <Typography
          variant="h5"
          component="span"
          aria-live={timer.status === 'running' ? 'off' : 'polite'}
          sx={{ fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}
        >
          {done ? t('timer.timeUp') : formatCountdown(left)}
        </Typography>
      </Stack>
      <LinearProgress
        variant="determinate"
        value={Math.min(100, Math.max(0, progress))}
        sx={{ my: 1, height: 6, borderRadius: 3 }}
        aria-hidden
      />
      <Stack direction="row" spacing={0.5} alignItems="center" flexWrap="wrap" useFlexGap>
        {timer.status === 'running' ? (
          <IconButton size="small" color="inherit" aria-label={t('timer.pause')} onClick={() => pauseTimer(timer.id)}>
            <PauseIcon />
          </IconButton>
        ) : null}
        {timer.status === 'paused' || timer.status === 'idle' ? (
          <IconButton size="small" color="inherit" aria-label={t('timer.resume')} onClick={() => resumeTimer(timer.id)}>
            <PlayArrowIcon />
          </IconButton>
        ) : null}
        <IconButton size="small" color="inherit" aria-label={t('timer.reset')} onClick={() => resetTimer(timer.id)}>
          <ReplayIcon />
        </IconButton>
        {!done ? (
          <Button size="small" color="inherit" onClick={() => adjustTimer(timer.id, -MINUTE)} aria-label={t('timer.minusMinute')}>
            −1 min
          </Button>
        ) : null}
        <Button size="small" color="inherit" onClick={() => adjustTimer(timer.id, MINUTE)} aria-label={t('timer.plusMinute')}>
          +1 min
        </Button>
        <Box sx={{ flexGrow: 1 }} />
        <IconButton size="small" color="inherit" aria-label={t('timer.cancel')} onClick={() => cancelTimer(timer.id)}>
          <CloseIcon />
        </IconButton>
      </Stack>
    </Box>
  );
}

function CustomTimerForm() {
  const { t } = useTranslation();
  const [label, setLabel] = useState('');
  const [duration, setDuration] = useState<DurationParts>({ h: '', m: '', s: '' });
  const seconds = toSeconds(duration);

  return (
    <Box
      component="form"
      onSubmit={(event: React.FormEvent) => {
        event.preventDefault();
        if (!seconds) return;
        startKitchenTimer({ label: label.trim() || t('timer.customLabel'), durationMs: seconds * 1000 });
        setLabel('');
        setDuration({ h: '', m: '', s: '' });
      }}
    >
      <Typography variant="subtitle2" sx={{ mb: 1 }}>
        {t('timer.custom')}
      </Typography>
      <Stack spacing={1.5}>
        <TextField
          size="small"
          label={t('timer.label')}
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          inputProps={{ maxLength: 100 }}
        />
        <DurationInput label={t('timer.duration')} value={duration} onChange={setDuration} />
        <Button type="submit" variant="contained" disabled={!seconds} startIcon={<PlayArrowIcon />}>
          {t('timer.start')}
        </Button>
      </Stack>
    </Box>
  );
}

/** The panel listing every timer, reachable from anywhere in the app. */
export function TimerPanel() {
  const { t } = useTranslation();
  const { timers, now, panelOpen } = useKitchenTimers();

  return (
    <Drawer
      anchor="right"
      open={panelOpen}
      onClose={() => setTimerPanelOpen(false)}
      sx={{ zIndex: (theme) => theme.zIndex.modal + 1 }}
      PaperProps={{ sx: { width: { xs: '100%', sm: 400 }, maxWidth: '100%' } }}
    >
      <Box sx={{ p: 2, pt: 'calc(16px + env(safe-area-inset-top))' }}>
        <Stack direction="row" alignItems="center" sx={{ mb: 2 }}>
          <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
            {t('timer.panelTitle')}
          </Typography>
          <IconButton aria-label={t('common.close')} onClick={() => setTimerPanelOpen(false)}>
            <CloseIcon />
          </IconButton>
        </Stack>
        {timers.length === 0 ? (
          <Typography color="text.secondary" sx={{ mb: 2 }}>
            {t('timer.none')}
          </Typography>
        ) : (
          <Stack spacing={1.5} sx={{ mb: 2 }}>
            {timers.map((timer) => (
              <TimerRow key={timer.id} timer={timer} now={now} />
            ))}
          </Stack>
        )}
        <Divider sx={{ mb: 2 }} />
        <CustomTimerForm />
      </Box>
    </Drawer>
  );
}

/** The alerts of timers whose time is up, above everything else. */
function FinishedAlerts() {
  const { t } = useTranslation();
  const { timers } = useKitchenTimers();
  const finished = timers.filter((timer) => timer.status === 'done');
  if (finished.length === 0) return null;

  return (
    <Stack
      spacing={1}
      sx={{
        position: 'fixed',
        top: 'calc(12px + env(safe-area-inset-top))',
        left: '50%',
        transform: 'translateX(-50%)',
        width: 'min(480px, calc(100% - 24px))',
        zIndex: (theme) => theme.zIndex.modal + 3,
      }}
    >
      {finished.map((timer) => (
        <Alert
          key={timer.id}
          severity="warning"
          variant="filled"
          role="alert"
          icon={<AlarmIcon />}
          action={
            <Stack direction="row" spacing={0.5} alignItems="center">
              <Button color="inherit" size="small" onClick={() => adjustTimer(timer.id, MINUTE)}>
                +1 min
              </Button>
              <Button color="inherit" size="small" onClick={() => adjustTimer(timer.id, 5 * MINUTE)}>
                +5 min
              </Button>
              <Button color="inherit" size="small" onClick={() => cancelTimer(timer.id)}>
                {t('timer.dismiss')}
              </Button>
            </Stack>
          }
          sx={{ alignItems: 'center', '& .MuiAlert-action': { pt: 0 } }}
        >
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {t('timer.finished')}
          </Typography>
          <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
            {timer.label}
            {timer.recipeTitle ? ` · ${timer.recipeTitle}` : ''}
          </Typography>
        </Alert>
      ))}
    </Stack>
  );
}

/**
 * Keeps the kitchen timers alive across the app: restores them from the device, saves
 * every change, ticks them, raises the alarms and offers a button to open the timer panel
 * whenever a timer exists.
 */
export function TimerHost() {
  const { t } = useTranslation();
  const userId = useLocalUserId();
  const { timers, panelOpen } = useKitchenTimers();
  const loadedFor = useRef<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    loadedFor.current = null;
    void readLocal<unknown>(userId, STORAGE_KEY).then((saved) => {
      if (cancelled) return;
      const restored = restoreTimers(saved);
      // Timers started before the saved ones were read (e.g. on a quick tap) are kept.
      const current = getTimerState().timers.filter((timer) => !restored.some((r) => r.id === timer.id));
      loadTimers([...restored, ...current]);
      loadedFor.current = userId;
    });
    return () => {
      cancelled = true;
    };
  }, [userId]);

  useEffect(() => {
    let previous = getTimerState().timers;
    return subscribeTimers(() => {
      const next = getTimerState().timers;
      if (next === previous) return;
      previous = next;
      if (userId && loadedFor.current === userId) void writeLocal(userId, STORAGE_KEY, next);
    });
  }, [userId]);

  useEffect(() => {
    const interval = window.setInterval(() => tickTimers(), 1000);
    // Throttled background tabs catch up as soon as they are visible again.
    const wake = () => tickTimers();
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('focus', wake);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('focus', wake);
    };
  }, []);

  useEffect(
    () =>
      onTimersFinished((finished) => {
        playTimerSound();
        vibrateForTimer();
        finished.forEach((timer) => {
          void notifyTimerFinished(t('timer.finished'), timer.recipeTitle ? `${timer.label} · ${timer.recipeTitle}` : timer.label);
        });
      }),
    [t]
  );

  const counting = timers.filter((timer) => timer.status !== 'done').length;

  return (
    <>
      {timers.length > 0 && !panelOpen ? (
        <Fab
          color="secondary"
          size="medium"
          aria-label={t('timer.openPanel', { count: timers.length })}
          onClick={() => setTimerPanelOpen(true)}
          sx={{ position: 'fixed', left: { xs: 16, md: 32 }, bottom: floatingBottom, zIndex: (theme) => theme.zIndex.speedDial }}
        >
          <Badge badgeContent={counting} color="primary">
            <AlarmIcon />
          </Badge>
        </Fab>
      ) : null}
      <TimerPanel />
      <FinishedAlerts />
    </>
  );
}
