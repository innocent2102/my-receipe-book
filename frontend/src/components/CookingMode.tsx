'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Badge,
  Box,
  Button,
  ButtonBase,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Drawer,
  IconButton,
  LinearProgress,
  Rating,
  Stack,

  TextField,
  Tooltip,
  Typography,
  alpha,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import AlarmIcon from '@mui/icons-material/Alarm';
import AlarmAddIcon from '@mui/icons-material/AlarmAdd';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import CheckIcon from '@mui/icons-material/Check';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CloseIcon from '@mui/icons-material/Close';
import FlagIcon from '@mui/icons-material/Flag';
import ListAltIcon from '@mui/icons-material/ListAlt';
import MicIcon from '@mui/icons-material/Mic';
import MicOffIcon from '@mui/icons-material/MicOff';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import RemoveIcon from '@mui/icons-material/Remove';
import { useTranslation } from '../i18n/LanguageProvider';
import {
  type CookingSession,
  type VoiceCommand,
  ingredientsForStep,
  saveCookingSession,
  useSpeak,
  useVoiceCommands,
  useWakeLock,
} from '../lib/cookingSession';
import { type RecipeTimer, recipeTimers, timerLabelFrom } from '../lib/durations';
import {
  activeRecipeTimers,
  cancelRecipeTimers,
  setTimerPanelOpen,
  useKitchenTimers,
} from '../lib/kitchenTimers';
import { formatIngredientAmount } from '../lib/measurement';
import { useDisplaySystem } from '../lib/measurementPreference';
import { RECIPE_IMAGE_TYPES } from '../lib/recipeImage';
import { capitalize } from '../lib/text';
import { InstructionText } from './InstructionText';
import { useRecipeTimerStarter } from './RecipeTimerStarter';
import { TimerRow, startKitchenTimer } from './TimerHost';
import { TimerEditDialog } from './TimerEditDialog';

export type CookingRecipe = {
  id: string;
  title: string;
  ingredients?: { id?: string; name: string; amount: number; unit: string }[];
  instructions?: string[];
  timers?: RecipeTimer[];
  servings?: number;
  rating?: number;
};

/** The recipe's non-empty steps, with their position in `instructions` (what timers point at). */
export function cookingSteps(recipe: Pick<CookingRecipe, 'instructions'>) {
  return (recipe.instructions ?? [])
    .map((text, position) => ({ text, position }))
    .filter((step) => step.text.trim() !== '');
}

const canScale = (servings: number | undefined): servings is number =>
  servings != null && Number.isSafeInteger(servings) && servings > 0;

/** Asks how many servings to cook and whether to resume a session left unfinished. */
export function StartCookingDialog({
  open,
  recipe,
  session,
  onClose,
  onStart,
}: {
  open: boolean;
  recipe: CookingRecipe;
  /** An unfinished session of this recipe, if any. */
  session: CookingSession | null;
  onClose: () => void;
  onStart: (choice: { resume: boolean; servings: number | null }) => void;
}) {
  const { t } = useTranslation();
  const steps = cookingSteps(recipe);
  const scalable = canScale(recipe.servings);
  const [servings, setServings] = useState<number | null>(null);

  useEffect(() => {
    if (open) setServings(session?.servings ?? (scalable ? recipe.servings! : null));
  }, [open, session, scalable, recipe.servings]);

  const stepper = scalable && servings != null ? (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        {t('cooking.servings')}
      </Typography>
      <Stack direction="row" alignItems="center" spacing={2} role="group" aria-label={t('cooking.servings')}>
        <IconButton
          aria-label={t('detail.decreaseServings')}
          onClick={() => setServings(Math.max(1, servings - 1))}
          disabled={servings <= 1}
          sx={{ border: 1, borderColor: 'divider' }}
        >
          <RemoveIcon />
        </IconButton>
        <Typography variant="h5" component="output" aria-live="polite" sx={{ minWidth: 40, textAlign: 'center', fontWeight: 700 }}>
          {servings}
        </Typography>
        <IconButton
          aria-label={t('detail.increaseServings')}
          onClick={() => setServings(servings + 1)}
          disabled={servings >= 999}
          sx={{ border: 1, borderColor: 'divider' }}
        >
          <AddIcon />
        </IconButton>
      </Stack>
    </Box>
  ) : null;

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>{session ? t('cooking.resumeTitle') : t('cooking.startTitle')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5}>
          {session ? (
            <DialogContentText>
              {t('cooking.resumeText', {
                step: Math.min(session.step, Math.max(0, steps.length - 1)) + 1,
                total: steps.length,
              })}
            </DialogContentText>
          ) : (
            <DialogContentText>{t('cooking.startText')}</DialogContentText>
          )}
          {stepper}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button onClick={onClose}>{t('common.cancel')}</Button>
        {session ? (
          <>
            <Button variant="outlined" onClick={() => onStart({ resume: false, servings })}>
              {t('cooking.restart')}
            </Button>
            <Button variant="contained" onClick={() => onStart({ resume: true, servings })}>
              {t('cooking.resume')}
            </Button>
          </>
        ) : (
          <Button variant="contained" onClick={() => onStart({ resume: false, servings })}>
            {t('cooking.start')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}

export type FinishCookingValues = { rating: number | null; note: string; photo: File | null };

/** Wrapping up: an optional rating, personal note and photo of the dish. */
export function FinishCookingDialog({
  open,
  initialRating,
  online,
  onClose,
  onFinish,
}: {
  open: boolean;
  initialRating?: number;
  online: boolean;
  onClose: () => void;
  onFinish: (values: FinishCookingValues) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [rating, setRating] = useState<number | null>(initialRating ?? null);
  const [note, setNote] = useState('');
  const [photo, setPhoto] = useState<File | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const photoInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setRating(initialRating ?? null);
    setNote('');
    setPhoto(null);
    setError(null);
  }, [open, initialRating]);

  const finish = async (values: FinishCookingValues) => {
    setSaving(true);
    setError(null);
    try {
      await onFinish(values);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : t('cooking.finishFailed'));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onClose={saving ? undefined : onClose} fullWidth maxWidth="sm" sx={{ zIndex: (theme) => theme.zIndex.modal + 1 }}>
      <DialogTitle>{t('cooking.finishTitle')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2.5}>
          <DialogContentText>{t('cooking.finishText')}</DialogContentText>
          <Box>
            <Typography component="legend" variant="body2" color="text.secondary">
              {t('add.rating')}
            </Typography>
            <Rating name="cooking-rating" size="large" value={rating} onChange={(_event, value) => setRating(value)} />
          </Box>
          <TextField
            label={t('cooking.note')}
            placeholder={t('add.notesPlaceholder')}
            value={note}
            onChange={(event) => setNote(event.target.value)}
            multiline
            minRows={3}
            inputProps={{ maxLength: 2000 }}
          />
          <Box>
            <input
              ref={photoInput}
              type="file"
              hidden
              accept={RECIPE_IMAGE_TYPES.join(',')}
              data-testid="cooking-photo-input"
              onChange={(event) => {
                setPhoto(event.target.files?.[0] ?? null);
                event.target.value = '';
              }}
            />
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              <Button
                variant="outlined"
                startIcon={<PhotoCameraIcon />}
                onClick={() => photoInput.current?.click()}
                disabled={!online || saving}
              >
                {t('cooking.addPhoto')}
              </Button>
              {photo ? (
                <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>
                  {photo.name}
                </Typography>
              ) : null}
            </Stack>
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
              {online ? t('cooking.photoHelp') : t('cooking.photoOffline')}
            </Typography>
          </Box>
          {error ? <Alert severity="error">{error}</Alert> : null}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1 }}>
        <Button onClick={onClose} disabled={saving}>
          {t('cooking.backToCooking')}
        </Button>
        <Button onClick={() => void finish({ rating: null, note: '', photo: null })} disabled={saving}>
          {t('cooking.skip')}
        </Button>
        <Button
          variant="contained"
          onClick={() => void finish({ rating, note, photo })}
          disabled={saving}
        >
          {t('cooking.saveAndFinish')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

/**
 * Full-screen, distraction-free cooking: one large step at a time, the ingredients it
 * needs, its timers and big controls. Progress is saved on the device after every change,
 * so the user can leave and resume — also offline.
 */
export function CookingMode({
  recipe,
  userId,
  initialSession,
  online,
  onClose,
  onFinish,
}: {
  recipe: CookingRecipe;
  userId: string | null;
  initialSession: CookingSession;
  online: boolean;
  /** Leaves cooking mode, keeping the session. */
  onClose: () => void;
  /** Saves the wrap-up and ends the session. */
  onFinish: (values: FinishCookingValues) => Promise<void>;
}) {
  const { t, locale } = useTranslation();
  const [displaySystem] = useDisplaySystem();
  const steps = useMemo(() => cookingSteps(recipe), [recipe]);
  const timers = useMemo(() => recipeTimers(recipe), [recipe]);
  const ingredients = recipe.ingredients ?? [];
  const [session, setSession] = useState<CookingSession>(() => ({
    ...initialSession,
    step: Math.min(initialSession.step, Math.max(0, steps.length - 1)),
  }));
  const [ingredientsOpen, setIngredientsOpen] = useState(false);
  const [voiceOn, setVoiceOn] = useState(false);
  const [confirmTimers, setConfirmTimers] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [customTimerOpen, setCustomTimerOpen] = useState(false);
  const { timers: kitchenTimers, now } = useKitchenTimers();
  const { requestTimer, timerDialog } = useRecipeTimerStarter(recipe);
  const speak = useSpeak(locale);
  useWakeLock(true);

  const total = steps.length;
  const current = steps[session.step];
  const isLast = session.step >= total - 1;
  const scale =
    canScale(recipe.servings) && session.servings ? session.servings / recipe.servings : 1;
  const stepTimers = current ? timers.filter((timer) => timer.step === current.position) : [];
  const stepIngredients = current ? ingredientsForStep(current.text, ingredients) : [];
  const recipeKitchenTimers = kitchenTimers.filter((timer) => timer.recipeId === recipe.id);

  const change = useCallback(
    (update: (previous: CookingSession) => CookingSession) => {
      setSession((previous) => {
        const next = update(previous);
        if (userId) void saveCookingSession(userId, next);
        return next;
      });
    },
    [userId]
  );

  const goTo = useCallback(
    (step: number) => change((previous) => ({ ...previous, step: Math.max(0, Math.min(total - 1, step)) })),
    [change, total]
  );

  const toggleIn = (list: number[], value: number) =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

  const amountOf = (index: number) => {
    const ingredient = ingredients[index];
    return formatIngredientAmount(
      { amount: ingredient.amount ? ingredient.amount * scale : 0, unit: ingredient.unit },
      displaySystem,
      locale,
      t
    );
  };

  const requestFinish = () => {
    if (activeRecipeTimers(recipe.id).length > 0) setConfirmTimers(true);
    else setFinishOpen(true);
  };

  const next = () => {
    if (isLast) requestFinish();
    else goTo(session.step + 1);
  };

  const handleVoice = useCallback(
    (command: VoiceCommand) => {
      if (command === 'next') goTo(session.step + 1);
      else if (command === 'previous') goTo(session.step - 1);
      else if (command === 'repeat' && current) speak(current.text);
      else if (command === 'ingredients') setIngredientsOpen(true);
    },
    [goTo, session.step, current, speak]
  );
  const voice = useVoiceCommands({ enabled: voiceOn, locale, onCommand: handleVoice });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, [role="slider"], [contenteditable="true"]')) return;
      if (ingredientsOpen || finishOpen || confirmTimers || customTimerOpen) return;
      if (event.key === 'ArrowRight') {
        event.preventDefault();
        goTo(session.step + 1);
      } else if (event.key === 'ArrowLeft') {
        event.preventDefault();
        goTo(session.step - 1);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [goTo, session.step, ingredientsOpen, finishOpen, confirmTimers, customTimerOpen]);

  const ingredientRow = (index: number) => {
    const prepared = session.prepared.includes(index);
    const amount = amountOf(index);
    return (
      <ButtonBase
        key={index}
        role="checkbox"
        aria-checked={prepared}
        aria-label={t('cooking.ingredientAria', { name: capitalize(ingredients[index].name) })}
        onClick={() => change((previous) => ({ ...previous, prepared: toggleIn(previous.prepared, index) }))}
        sx={{
          width: '100%',
          justifyContent: 'flex-start',
          textAlign: 'left',
          gap: 1.5,
          px: 2,
          py: 1.5,
          borderRadius: 2,
          minHeight: 56,
        }}
      >
        {prepared ? <CheckCircleIcon color="secondary" /> : <RadioButtonUncheckedIcon sx={{ color: 'text.disabled' }} />}
        <Typography
          sx={{
            flex: 1,
            fontSize: '1.1rem',
            fontWeight: 500,
            textDecoration: prepared ? 'line-through' : 'none',
            color: prepared ? 'text.secondary' : 'text.primary',
          }}
        >
          {capitalize(ingredients[index].name)}
        </Typography>
        {amount ? (
          <Typography sx={{ color: 'warning.main', fontWeight: 700, whiteSpace: 'nowrap' }}>{amount}</Typography>
        ) : null}
      </ButtonBase>
    );
  };

  const done = current ? session.done.includes(session.step) : false;

  return (
    <Dialog
      open
      fullScreen
      onClose={onClose}
      aria-labelledby="cooking-mode-title"
      PaperProps={{ sx: { bgcolor: 'background.default' } }}
    >
      <Box
        sx={{
          display: 'flex',
          flexDirection: 'column',
          height: '100%',
          pt: 'env(safe-area-inset-top)',
          pb: 'env(safe-area-inset-bottom)',
        }}
      >
        {/* Top bar */}
        <Stack direction="row" alignItems="center" spacing={1} sx={{ px: { xs: 1, sm: 2 }, py: 1 }}>
          <Tooltip title={t('cooking.leave')}>
            <IconButton aria-label={t('cooking.leave')} onClick={onClose} size="large">
              <CloseIcon />
            </IconButton>
          </Tooltip>
          <Typography id="cooking-mode-title" variant="h6" component="h1" noWrap sx={{ flexGrow: 1, fontWeight: 700 }}>
            {recipe.title}
          </Typography>
          {voice.supported ? (
            <Tooltip title={voiceOn ? t('cooking.voiceOff') : t('cooking.voiceOn')}>
              <IconButton
                size="large"
                aria-label={voiceOn ? t('cooking.voiceOff') : t('cooking.voiceOn')}
                aria-pressed={voiceOn}
                color={voiceOn ? 'primary' : 'default'}
                onClick={() => setVoiceOn((on) => !on)}
              >
                {voiceOn ? <MicIcon /> : <MicOffIcon />}
              </IconButton>
            </Tooltip>
          ) : null}
          <Tooltip title={t('cooking.ingredients')}>
            <IconButton size="large" aria-label={t('cooking.ingredients')} onClick={() => setIngredientsOpen(true)}>
              <ListAltIcon />
            </IconButton>
          </Tooltip>
          <Tooltip title={t('timer.panelTitle')}>
            <IconButton size="large" aria-label={t('timer.panelTitle')} onClick={() => setTimerPanelOpen(true)}>
              <Badge badgeContent={kitchenTimers.filter((timer) => timer.status !== 'done').length} color="secondary">
                <AlarmIcon />
              </Badge>
            </IconButton>
          </Tooltip>
        </Stack>

        {voiceOn && voice.error ? (
          <Alert severity="warning" sx={{ mx: 2 }} onClose={() => setVoiceOn(false)}>
            {t('cooking.voiceError')}
          </Alert>
        ) : voiceOn ? (
          <Typography variant="body2" color="text.secondary" sx={{ px: 2 }}>
            {t('cooking.voiceHint')}
          </Typography>
        ) : null}

        {/* Progress */}
        <Box sx={{ px: 2, pt: 1 }}>
          <Stack direction="row" justifyContent="space-between" alignItems="baseline">
            <Typography variant="subtitle1" sx={{ fontWeight: 700 }} aria-live="polite">
              {t('cooking.stepOf', { step: session.step + 1, total })}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t('cooking.doneCount', { done: session.done.length, total })}
            </Typography>
          </Stack>
          <LinearProgress
            variant="determinate"
            value={total ? ((session.step + 1) / total) * 100 : 0}
            aria-label={t('cooking.progress')}
            sx={{ height: 8, borderRadius: 4, my: 1 }}
          />
          <Box
            component="nav"
            aria-label={t('cooking.stepNav')}
            sx={{ display: 'flex', gap: 1, overflowX: 'auto', py: 0.5, scrollbarWidth: 'thin' }}
          >
            {steps.map((_step, index) => {
              const isCurrent = index === session.step;
              const isDone = session.done.includes(index);
              return (
                <ButtonBase
                  key={index}
                  aria-label={t('cooking.goToStep', { number: index + 1 })}
                  aria-current={isCurrent ? 'step' : undefined}
                  onClick={() => goTo(index)}
                  sx={{
                    flexShrink: 0,
                    width: 44,
                    height: 44,
                    borderRadius: '50%',
                    fontWeight: 700,
                    border: 2,
                    borderColor: isCurrent ? 'primary.main' : 'divider',
                    bgcolor: isDone ? 'secondary.main' : isCurrent ? (theme) => alpha(theme.palette.primary.main, 0.15) : 'transparent',
                    color: isDone ? 'secondary.contrastText' : 'text.primary',
                  }}
                >
                  {isDone ? <CheckIcon fontSize="small" /> : index + 1}
                </ButtonBase>
              );
            })}
          </Box>
        </Box>

        {/* Current step */}
        <Box
          sx={{
            flex: 1,
            overflowY: 'auto',
            px: 2,
            py: 2,
            display: 'grid',
            gap: 3,
            alignContent: 'start',
            gridTemplateColumns: '1fr',
            '@media (orientation: landscape) and (min-width: 600px)': {
              gridTemplateColumns: 'minmax(0, 3fr) minmax(0, 2fr)',
            },
          }}
        >
          <Box>
            {current ? (
              <Typography
                component="p"
                sx={{
                  fontSize: { xs: '1.5rem', sm: '1.9rem', md: '2.2rem' },
                  lineHeight: 1.45,
                  fontWeight: 500,
                  overflowWrap: 'anywhere',
                  opacity: done ? 0.6 : 1,
                }}
              >
                <InstructionText text={current.text} timers={stepTimers} onStartTimer={requestTimer} size="medium" />
              </Typography>
            ) : (
              <Typography color="text.secondary">{t('cooking.noSteps')}</Typography>
            )}
            {current ? (
              <Stack direction="row" spacing={1.5} sx={{ mt: 3 }} flexWrap="wrap" useFlexGap>
                <Button
                  size="large"
                  variant={done ? 'contained' : 'outlined'}
                  color="secondary"
                  startIcon={done ? <CheckCircleIcon /> : <RadioButtonUncheckedIcon />}
                  aria-pressed={done}
                  onClick={() => change((previous) => ({ ...previous, done: toggleIn(previous.done, previous.step) }))}
                  sx={{ minHeight: 52 }}
                >
                  {done ? t('cooking.stepDone') : t('cooking.markDone')}
                </Button>
                <Button size="large" startIcon={<AlarmAddIcon />} onClick={() => setCustomTimerOpen(true)} sx={{ minHeight: 52 }}>
                  {t('timer.add')}
                </Button>
              </Stack>
            ) : null}
          </Box>

          <Stack spacing={3}>
            {stepIngredients.length > 0 ? (
              <Box component="section" aria-labelledby="cooking-step-ingredients">
                <Typography id="cooking-step-ingredients" variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
                  {t('cooking.stepIngredients')}
                </Typography>
                <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 2 }}>{stepIngredients.map(ingredientRow)}</Box>
              </Box>
            ) : null}
            {recipeKitchenTimers.length > 0 ? (
              <Box component="section" aria-labelledby="cooking-active-timers">
                <Typography id="cooking-active-timers" variant="subtitle1" sx={{ fontWeight: 700, mb: 1 }}>
                  {t('cooking.activeTimers')}
                </Typography>
                <Stack spacing={1}>
                  {recipeKitchenTimers.map((timer) => (
                    <TimerRow key={timer.id} timer={timer} now={now} />
                  ))}
                </Stack>
              </Box>
            ) : null}
          </Stack>
        </Box>

        {/* Navigation */}
        <Stack direction="row" spacing={2} sx={{ p: 2, borderTop: 1, borderColor: 'divider' }}>
          <Button
            fullWidth
            size="large"
            variant="outlined"
            startIcon={<ArrowBackIcon />}
            onClick={() => goTo(session.step - 1)}
            disabled={session.step === 0}
            sx={{ minHeight: 64, fontSize: '1.1rem' }}
          >
            {t('cooking.previous')}
          </Button>
          <Button
            fullWidth
            size="large"
            variant="contained"
            endIcon={isLast ? <FlagIcon /> : <ArrowForwardIcon />}
            onClick={next}
            disabled={total === 0}
            sx={{ minHeight: 64, fontSize: '1.1rem' }}
          >
            {isLast ? t('cooking.finish') : t('cooking.next')}
          </Button>
        </Stack>
      </Box>

      <Drawer
        anchor="bottom"
        open={ingredientsOpen}
        onClose={() => setIngredientsOpen(false)}
        sx={{ zIndex: (theme) => theme.zIndex.modal + 1 }}
        PaperProps={{ sx: { maxHeight: '85vh', borderTopLeftRadius: 16, borderTopRightRadius: 16 } }}
      >
        <Box sx={{ p: 2, pb: 'calc(16px + env(safe-area-inset-bottom))', width: '100%', maxWidth: 720, mx: 'auto' }}>
          <Stack direction="row" alignItems="center" sx={{ mb: 1 }}>
            <Typography variant="h6" component="h2" sx={{ flexGrow: 1 }}>
              {t('cooking.ingredients')}
              {session.servings ? (
                <Typography component="span" color="text.secondary" sx={{ ml: 1 }}>
                  {t('cooking.forServings', { count: session.servings })}
                </Typography>
              ) : null}
            </Typography>
            <IconButton aria-label={t('common.close')} onClick={() => setIngredientsOpen(false)}>
              <CloseIcon />
            </IconButton>
          </Stack>
          {ingredients.length ? (
            ingredients.map((_ingredient, index) => ingredientRow(index))
          ) : (
            <Typography color="text.secondary">{t('detail.noIngredients')}</Typography>
          )}
        </Box>
      </Drawer>

      <Dialog open={confirmTimers} onClose={() => setConfirmTimers(false)} sx={{ zIndex: (theme) => theme.zIndex.modal + 1 }}>
        <DialogTitle>{t('cooking.timersRunningTitle')}</DialogTitle>
        <DialogContent>
          <DialogContentText>{t('cooking.timersRunningText')}</DialogContentText>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmTimers(false)}>{t('cooking.keepCooking')}</Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => {
              cancelRecipeTimers(recipe.id);
              setConfirmTimers(false);
              setFinishOpen(true);
            }}
          >
            {t('cooking.cancelTimersAndFinish')}
          </Button>
        </DialogActions>
      </Dialog>

      <FinishCookingDialog
        open={finishOpen}
        initialRating={recipe.rating}
        online={online}
        onClose={() => setFinishOpen(false)}
        onFinish={async (values) => {
          await onFinish(values);
          setFinishOpen(false);
        }}
      />

      <TimerEditDialog
        open={customTimerOpen}
        mode="start"
        title={t('timer.addTitle')}
        onClose={() => setCustomTimerOpen(false)}
        onSave={(draft) => {
          startKitchenTimer({
            label: current ? timerLabelFrom(current.text) : t('timer.customLabel'),
            durationMs: draft.seconds * 1000,
            recipeId: recipe.id,
            recipeTitle: recipe.title,
            step: current?.position,
          });
          setCustomTimerOpen(false);
        }}
      />
      {timerDialog}
    </Dialog>
  );
}
