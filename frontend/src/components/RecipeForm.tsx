'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import {
  Typography,
  TextField,
  Button,
  Box,
  IconButton,
  Grid,
  Chip,
  Stack,
  Alert,
  Autocomplete,
  Rating,
} from '@mui/material';
import TimerOutlinedIcon from '@mui/icons-material/TimerOutlined';
import AlarmAddIcon from '@mui/icons-material/AlarmAdd';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import AddIcon from '@mui/icons-material/Add';
import CloseIcon from '@mui/icons-material/Close';
import DeleteIcon from '@mui/icons-material/Delete';
import PhotoCameraIcon from '@mui/icons-material/PhotoCamera';
import ContentPasteIcon from '@mui/icons-material/ContentPaste';
import LinkIcon from '@mui/icons-material/Link';
import RestaurantMenuIcon from '@mui/icons-material/RestaurantMenu';
import { Ingredient, generateId } from '@my-receipe-book/shared';
import { useTranslation } from '../i18n/LanguageProvider';
import type { TranslationKey } from '../i18n/translations';
import { capitalize } from '../lib/text';
import type { ServedWithLink } from '../lib/localDb';
import { isYouTubeUrl, youTubeEmbedUrl } from '../lib/youtube';
import { useNameCatalog } from '../lib/useNameCatalog';
import {
  RECIPE_IMAGE_TYPES,
  imageFileFromTransfer,
  isDisplayableImageUrl,
  readImageFromClipboard,
  uploadRecipeImage,
} from '../lib/recipeImage';
import { useAiFeatures } from '../lib/aiFeatures';
import {
  CalorieEstimateError,
  MAX_SERVING_CALORIES,
  parseCaloriesInput,
  requestCalorieEstimate,
  useCalorieSettings,
} from '../lib/calories';
import { useOnline } from '../lib/useOnline';
import {
  type RecipeTimer,
  detectDurations,
  formatDuration,
  reconcileStepTimers,
} from '../lib/durations';
import { AiBadge } from './AiBadge';
import { TimerEditDialog, type TimerDraft } from './TimerEditDialog';
import { RecipeThumbnail } from './RecipeThumbnail';

type StepTimer = Omit<RecipeTimer, 'step'>;

interface InstructionItem {
  id: string;
  text: string;
  timers: StepTimer[];
}

function stepTimersOf(text: string, step: number, timers: RecipeTimer[] | undefined): StepTimer[] {
  if (!timers) {
    // Recipes saved before timers existed: offer what the text says.
    return detectDurations(text).map(({ text: phrase, seconds, maxSeconds }) => ({
      seconds,
      ...(maxSeconds !== undefined ? { maxSeconds } : {}),
      text: phrase,
    }));
  }
  return timers.filter((timer) => timer.step === step).map(({ step: _step, ...timer }) => timer);
}

function timerChipLabel(timer: StepTimer): string {
  const duration = timer.maxSeconds
    ? `${formatDuration(timer.seconds)} – ${formatDuration(timer.maxSeconds)}`
    : formatDuration(timer.seconds);
  return timer.label ? `${timer.label} · ${duration}` : duration;
}

export interface RecipeFormValues {
  title: string;
  description?: string;
  ingredients: Array<{ name: string; amount: number; unit: string }>;
  instructions: string[];
  prepTime?: number;
  cookTime?: number;
  servings?: number;
  /** kcal per serving. */
  calories?: number;
  /** Timers of the steps; `step` indexes `instructions`. */
  timers?: RecipeTimer[];
  /** The owner's 1-5 star rating. */
  rating?: number;
  /** The owner's personal cooking notes. */
  notes?: string;
  tags?: string[];
  videoUrl?: string;
  imageUrl?: string;
  servedWith?: ServedWithLink[];
}

/** A recipe that can be picked as a "serve with" link. */
export type LinkableRecipe = { id: string; title: string };

interface RecipeFormProps {
  /** Pre-fills the form; omit when creating a new recipe. */
  initialValues?: RecipeFormValues;
  /** The user's other recipes, offered in the "serve with" picker. */
  linkableRecipes?: LinkableRecipe[];
  submitLabel: string;
  submittingLabel: string;
  /** Should throw an `Error` to surface a message in the form. */
  onSubmit: (values: RecipeFormValues) => Promise<void>;
  onCancel: () => void;
}

const IMAGE_ERROR_CODES = ['unsupported_type', 'too_large', 'empty'] as const;

function imageErrorKey(code: string): TranslationKey {
  const known = IMAGE_ERROR_CODES.find((candidate) => candidate === code);
  return (known ? `add.imageError.${known}` : 'add.imageError.generic') as TranslationKey;
}

function isWebAddress(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

export function RecipeForm({
  initialValues,
  linkableRecipes = [],
  submitLabel,
  submittingLabel,
  onSubmit,
  onCancel,
}: RecipeFormProps) {
  const { t } = useTranslation();
  const [title, setTitle] = useState(initialValues?.title ?? '');
  const [description, setDescription] = useState(initialValues?.description ?? '');
  const [prepTime, setPrepTime] = useState<number | ''>(initialValues?.prepTime ?? '');
  const [cookTime, setCookTime] = useState<number | ''>(initialValues?.cookTime ?? '');
  const [servings, setServings] = useState<number | ''>(initialValues?.servings ?? '');
  const [calories, setCalories] = useState(
    initialValues?.calories != null ? String(initialValues.calories) : ''
  );
  const [estimating, setEstimating] = useState(false);
  const [calorieNotice, setCalorieNotice] = useState<
    { severity: 'success' | 'error'; message: string } | null
  >(null);
  const { status: sessionStatus } = useSession();
  const online = useOnline();
  const { settings: calorieSettings } = useCalorieSettings();
  const aiFeatures = useAiFeatures(
    calorieSettings.calorieTracking && sessionStatus === 'authenticated' && online
  );
  const [ingredients, setIngredients] = useState<Ingredient[]>(() =>
    (initialValues?.ingredients ?? []).map((ing) => ({ id: generateId(), ...ing }))
  );
  const pendingIngredientFocus = useRef<{ button: HTMLButtonElement; actions: HTMLElement } | null>(null);
  const ingredientNameInputs = useRef(new Map<string, HTMLInputElement>());
  const pendingNameFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    const newRowId = pendingNameFocus.current;
    if (newRowId) {
      pendingNameFocus.current = null;
      ingredientNameInputs.current.get(newRowId)?.focus();
    }
    const pending = pendingIngredientFocus.current;
    if (!pending) return;
    pendingIngredientFocus.current = null;
    const { button, actions } = pending;
    const target = button.disabled ? actions.querySelector<HTMLButtonElement>('button:not(:disabled)') : button;
    target?.focus();
  }, [ingredients]);

  const [instructions, setInstructions] = useState<InstructionItem[]>(() =>
    (initialValues?.instructions ?? []).map((text, step) => ({
      id: generateId(),
      text,
      timers: stepTimersOf(text, step, initialValues?.timers),
    }))
  );
  const [timerEditor, setTimerEditor] = useState<{ stepId: string; index: number | null } | null>(null);
  const [rating, setRating] = useState<number | null>(initialValues?.rating ?? null);
  const [notes, setNotes] = useState(initialValues?.notes ?? '');
  const instructionInputs = useRef(new Map<string, HTMLTextAreaElement>());
  const pendingStepFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    const newStepId = pendingStepFocus.current;
    if (!newStepId) return;
    pendingStepFocus.current = null;
    instructionInputs.current.get(newStepId)?.focus();
  }, [instructions]);
  const [tags, setTags] = useState<string[]>(initialValues?.tags ?? []);
  const [videoUrl, setVideoUrl] = useState(initialValues?.videoUrl ?? '');
  const [imageUrl, setImageUrl] = useState(initialValues?.imageUrl ?? '');
  const [isUploadingImage, setIsUploadingImage] = useState(false);
  const [tagInput, setTagInput] = useState('');
  const [servedWith, setServedWith] = useState<ServedWithLink[]>(initialValues?.servedWith ?? []);
  const [linkRecipeInput, setLinkRecipeInput] = useState('');
  const [linkUrl, setLinkUrl] = useState('');
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrlInvalid, setLinkUrlInvalid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const ingredientCatalog = useNameCatalog('/api/ingredients', 'ingredient');
  const tagCatalog = useNameCatalog('/api/tags', 'tag');
  const unitCatalog = useNameCatalog('/api/units', 'unit');

  /** A dropdown suggestion with a ✕ that drops it from the user's catalog. */
  const forgettableOption = (
    catalog: { forget: (name: string) => Promise<void> },
    ariaKey: TranslationKey
  ) =>
    function renderForgettableOption(props: React.HTMLAttributes<HTMLLIElement>, option: string) {
      const { key, ...optionProps } = props as React.HTMLAttributes<HTMLLIElement> & { key: string };
      return (
        <Box
          component="li"
          key={key}
          {...optionProps}
          sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
        >
          <Box component="span" sx={{ flexGrow: 1 }}>
            {option}
          </Box>
          <IconButton
            size="small"
            edge="end"
            aria-label={t(ariaKey, { name: option })}
            onMouseDown={(event) => event.preventDefault()}
            onClick={(event) => {
              event.stopPropagation();
              void catalog.forget(option);
            }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>
      );
    };

  const videoEmbedUrl = youTubeEmbedUrl(videoUrl);
  const addIngredient = () => {
    const id = generateId();
    // Newest row first, with its name field focused, so the user can type straight away.
    pendingNameFocus.current = id;
    setIngredients([
      {
        id,
        name: '',
        amount: 0,
        unit: '',
      },
      ...ingredients,
    ]);
  };

  const removeIngredient = (id: string) => {
    setIngredients(ingredients.filter((ing) => ing.id !== id));
  };

  const moveIngredient = (index: number, offset: number, button: HTMLButtonElement) => {
    const destination = index + offset;
    if (destination < 0 || destination >= ingredients.length) return;

    const actions = button.parentElement;
    if (actions) pendingIngredientFocus.current = { button, actions };

    const reordered = [...ingredients];
    [reordered[index], reordered[destination]] = [reordered[destination], reordered[index]];
    setIngredients(reordered);
  };

  const updateIngredient = (id: string, field: keyof Ingredient, value: string | number) => {
    setIngredients(
      ingredients.map((ing) =>
        ing.id === id ? { ...ing, [field]: value } : ing
      )
    );
  };

  const addInstruction = () => {
    const id = generateId();
    // Focus the new step so the user can type it straight away.
    pendingStepFocus.current = id;
    setInstructions([
      ...instructions,
      {
        id,
        text: '',
        timers: [],
      },
    ]);
  };

  const removeInstruction = (id: string) => {
    setInstructions(instructions.filter((inst) => inst.id !== id));
  };

  const updateInstruction = (id: string, text: string) => {
    setInstructions(
      instructions.map((inst) =>
        inst.id === id
          ? { ...inst, text, timers: reconcileStepTimers(inst.text, text, inst.timers) }
          : inst
      )
    );
  };

  const editingStep = timerEditor ? instructions.find((inst) => inst.id === timerEditor.stepId) : undefined;
  const editingTimer =
    editingStep && timerEditor?.index != null ? editingStep.timers[timerEditor.index] : undefined;

  const saveTimer = (draft: TimerDraft) => {
    if (!timerEditor) return;
    setInstructions(
      instructions.map((inst) => {
        if (inst.id !== timerEditor.stepId) return inst;
        if (timerEditor.index === null) return { ...inst, timers: [...inst.timers, draft] };
        return {
          ...inst,
          timers: inst.timers.map((timer, index) =>
            // An edited timer keeps its phrase so it stays attached to the text.
            index === timerEditor.index ? { ...draft, ...(timer.text ? { text: timer.text } : {}) } : timer
          ),
        };
      })
    );
    setTimerEditor(null);
  };

  const removeTimer = (stepId: string, timerIndex: number) => {
    setInstructions(
      instructions.map((inst) =>
        inst.id === stepId ? { ...inst, timers: inst.timers.filter((_timer, index) => index !== timerIndex) } : inst
      )
    );
  };

  const handleAddTag = () => {
    const tag = tagInput.trim().replace(/\s+/g, ' ');
    // Case-insensitive so "Dinner" is not added next to an existing "dinner".
    if (!tag || tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) return;

    setTags([...tags, tag]);
    setTagInput('');
    void tagCatalog.remember(tag);
  };

  const handleRemoveTag = (tagToRemove: string) => {
    setTags(tags.filter((tag) => tag !== tagToRemove));
  };

  const linkedRecipeIds = new Set(
    servedWith.flatMap((link) => ('recipeId' in link ? [link.recipeId] : []))
  );

  const addRecipeLink = (recipe: LinkableRecipe | null) => {
    if (!recipe || linkedRecipeIds.has(recipe.id)) return;
    setServedWith([...servedWith, { recipeId: recipe.id, title: recipe.title }]);
    setLinkRecipeInput('');
  };

  const addUrlLink = () => {
    const url = linkUrl.trim();
    if (!url) return;
    if (!isWebAddress(url)) {
      setLinkUrlInvalid(true);
      return;
    }
    if (!servedWith.some((link) => 'url' in link && link.url === url)) {
      setServedWith([...servedWith, { url, title: linkTitle.trim() || url }]);
    }
    setLinkUrl('');
    setLinkTitle('');
    setLinkUrlInvalid(false);
  };

  const removeLink = (index: number) => {
    setServedWith(servedWith.filter((_link, i) => i !== index));
  };

  const handleImageFile = async (file: File | undefined) => {
    if (!file) return;

    setError(null);
    setIsUploadingImage(true);
    const result = await uploadRecipeImage(file);
    setIsUploadingImage(false);

    if ('url' in result) {
      setImageUrl(result.url);
    } else {
      setError(t(imageErrorKey(result.errorCode)));
    }
  };

  /** Ctrl+V of a copied picture anywhere in the photo area. Pasting a link still works. */
  const handleImagePaste = (event: React.ClipboardEvent) => {
    const file = imageFileFromTransfer(event.clipboardData);
    if (!file) return;

    event.preventDefault();
    void handleImageFile(file);
  };

  const handleImageDrop = (event: React.DragEvent) => {
    const file = imageFileFromTransfer(event.dataTransfer);
    if (!file) return;

    event.preventDefault();
    void handleImageFile(file);
  };

  /** For users who copied a picture but are not typing in the field. */
  const pasteImageFromClipboard = async () => {
    const file = await readImageFromClipboard();
    if (!file) {
      setError(t('add.imageError.clipboard_empty'));
      return;
    }
    await handleImageFile(file);
  };

  const estimateCalories = async () => {
    setCalorieNotice(null);
    const named = ingredients
      .filter((ingredient) => ingredient.name.trim())
      .map(({ name, amount, unit }) => ({ name: name.trim(), amount, unit }));
    if (named.length === 0) {
      setCalorieNotice({ severity: 'error', message: t('calories.error.missing_ingredients') });
      return;
    }
    setEstimating(true);
    try {
      const estimate = await requestCalorieEstimate({
        title: title.trim(),
        servings: servings ? Number(servings) : undefined,
        ingredients: named,
      });
      setCalories(String(estimate.caloriesPerServing));
      setCalorieNotice({
        severity: 'success',
        message: t('calories.estimated', {
          count: estimate.caloriesPerServing,
          total: estimate.totalCalories,
          servings: estimate.servings,
        }),
      });
    } catch (err) {
      const code = err instanceof CalorieEstimateError ? err.code : 'generic';
      setCalorieNotice({ severity: 'error', message: t(`calories.error.${code}` as TranslationKey) });
    } finally {
      setEstimating(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!title.trim()) {
      setError(t('add.titleRequired'));
      return;
    }

    const trimmedVideoUrl = videoUrl.trim();
    if (trimmedVideoUrl && !isYouTubeUrl(trimmedVideoUrl)) {
      setError(t('add.videoUrlInvalid'));
      return;
    }

    const parsedCalories = parseCaloriesInput(calories);
    if (parsedCalories === null) {
      setError(t('calories.invalid'));
      return;
    }

    setIsSubmitting(true);

    try {
      await onSubmit({
        title: title.trim(),
        description: description.trim() || undefined,
        ingredients: ingredients.map(({ id, ...rest }) => rest),
        instructions: instructions.map((inst) => inst.text.trim()),
        timers: instructions.flatMap((inst, step) => inst.timers.map((timer) => ({ step, ...timer }))),
        rating: rating ?? undefined,
        notes: notes.trim() || undefined,
        prepTime: prepTime ? Number(prepTime) : undefined,
        cookTime: cookTime ? Number(cookTime) : undefined,
        servings: servings ? Number(servings) : undefined,
        calories: parsedCalories,
        tags: tags.length > 0 ? tags : undefined,
        videoUrl: trimmedVideoUrl || undefined,
        imageUrl: imageUrl.trim() || undefined,
        servedWith: servedWith.length > 0 ? servedWith : undefined,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t('add.saveFailedGeneric'));
      console.error('Error saving recipe:', err);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      {error && (
        <Alert severity="error" sx={{ mb: 3 }} onClose={() => setError(null)}>
          {error}
        </Alert>
      )}

      <Grid container spacing={3}>
        {/* Basic Information */}
        <Grid item xs={12}>
          <TextField
            fullWidth
            label={t('add.titleLabel')}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
        </Grid>

        <Grid item xs={12}>
          <TextField
            fullWidth
            multiline
            rows={3}
            label={t('add.descriptionLabel')}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={t('add.descriptionPlaceholder')}
          />
        </Grid>

        <Grid item xs={12}>
          <TextField
            fullWidth
            type="url"
            label={t('add.videoUrl')}
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder={t('add.videoUrlPlaceholder')}
            error={videoUrl.trim() !== '' && !isYouTubeUrl(videoUrl)}
            helperText={
              videoUrl.trim() !== '' && !isYouTubeUrl(videoUrl)
                ? t('add.videoUrlInvalid')
                : t('add.videoUrlHelp')
            }
          />
          {videoEmbedUrl ? (
            <Box
              sx={{
                position: 'relative',
                width: '100%',
                pt: '56.25%',
                mt: 2,
                borderRadius: 1,
                overflow: 'hidden',
              }}
            >
              <Box
                component="iframe"
                src={videoEmbedUrl}
                title={t('add.videoPreview')}
                allow="accelerometer; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                sx={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  border: 0,
                }}
              />
            </Box>
          ) : null}
        </Grid>

        <Grid item xs={12}>
          <Typography variant="h6" gutterBottom>
            {t('add.image')}
          </Typography>
          <Box
            onPaste={handleImagePaste}
            onDrop={handleImageDrop}
            onDragOver={(e) => e.preventDefault()}
            sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: 'wrap' }}
          >
            <RecipeThumbnail imageUrl={imageUrl} alt={t('add.imagePreview')} size={96} />
            <Box sx={{ flex: 1, minWidth: 240 }}>
              <TextField
                fullWidth
                label={t('add.imageUrl')}
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder={t('add.imageUrlPlaceholder')}
                error={imageUrl.trim() !== '' && !isDisplayableImageUrl(imageUrl)}
                helperText={
                  imageUrl.trim() !== '' && !isDisplayableImageUrl(imageUrl)
                    ? t('add.imageUrlInvalid')
                    : t('add.imageHelp')
                }
              />
              <Box sx={{ display: 'flex', gap: 1, mt: 1 }}>
                <Button
                  component="label"
                  variant="outlined"
                  size="small"
                  startIcon={<PhotoCameraIcon />}
                  disabled={isUploadingImage}
                >
                  {isUploadingImage ? t('add.imageUploading') : t('add.imageUpload')}
                  <input
                    type="file"
                    hidden
                    accept={RECIPE_IMAGE_TYPES.join(',')}
                    onChange={(e) => {
                      void handleImageFile(e.target.files?.[0]);
                      // Lets the user re-pick the same file after an error.
                      e.target.value = '';
                    }}
                  />
                </Button>
                <Button
                  variant="outlined"
                  size="small"
                  startIcon={<ContentPasteIcon />}
                  disabled={isUploadingImage}
                  onClick={() => void pasteImageFromClipboard()}
                >
                  {t('add.imagePaste')}
                </Button>
                {imageUrl ? (
                  <Button size="small" color="error" onClick={() => setImageUrl('')}>
                    {t('add.imageRemove')}
                  </Button>
                ) : null}
              </Box>
            </Box>
          </Box>
        </Grid>

        <Grid item xs={12} sm={4}>
          <TextField
            fullWidth
            type="number"
            label={t('add.prepTime')}
            value={prepTime}
            onChange={(e) => setPrepTime(e.target.value ? Number(e.target.value) : '')}
          />
        </Grid>

        <Grid item xs={12} sm={4}>
          <TextField
            fullWidth
            type="number"
            label={t('add.cookTime')}
            value={cookTime}
            onChange={(e) => setCookTime(e.target.value ? Number(e.target.value) : '')}
          />
        </Grid>

        <Grid item xs={12} sm={4}>
          <TextField
            fullWidth
            type="number"
            label={t('add.servings')}
            value={servings}
            onChange={(e) => setServings(e.target.value ? Number(e.target.value) : '')}
          />
        </Grid>

        {/* Ingredients */}
        <Grid item xs={12}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
            <Typography variant="h6">{t('add.ingredients')}</Typography>
            <Button
              startIcon={<AddIcon />}
              onClick={addIngredient}
              variant="outlined"
              size="small"
            >
              {t('add.addIngredient')}
            </Button>
          </Box>

          <Stack spacing={2}>
            {ingredients.map((ingredient, index) => (
              <Box
                key={ingredient.id}
                sx={{
                  display: 'grid',
                  gridTemplateColumns: {
                    xs: 'repeat(2, minmax(0, 1fr))',
                    sm: 'minmax(0, 2fr) minmax(0, 110px) minmax(0, 1fr) auto',
                  },
                  gap: { xs: 1, sm: 2 },
                  alignItems: 'center',
                  p: 2,
                  border: '1px solid',
                  borderColor: 'divider',
                  borderRadius: 1,
                }}
              >
                <Autocomplete
                  freeSolo
                  autoHighlight
                  selectOnFocus
                  handleHomeEndKeys
                  options={ingredientCatalog.options}
                  inputValue={ingredient.name}
                  value={ingredient.name}
                  sx={{ gridColumn: { xs: '1 / -1', sm: 'auto' } }}
                  onInputChange={(_event, newInputValue) =>
                    updateIngredient(ingredient.id, 'name', newInputValue)
                  }
                  onChange={(_event, newValue) => {
                    const name = typeof newValue === 'string' ? newValue : '';
                    updateIngredient(ingredient.id, 'name', name);
                    void ingredientCatalog.remember(name);
                  }}
                  onBlur={() => void ingredientCatalog.remember(ingredient.name)}
                  renderOption={forgettableOption(ingredientCatalog, 'add.forgetIngredientAria')}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      inputRef={(input: HTMLInputElement | null) => {
                        if (input) ingredientNameInputs.current.set(ingredient.id, input);
                        else ingredientNameInputs.current.delete(ingredient.id);
                      }}
                      label={t('add.ingredientName')}
                      placeholder={t('add.ingredientNamePlaceholder')}
                    />
                  )}
                />
                <TextField
                  label={t('add.amount')}
                  type="number"
                  value={ingredient.amount || ''}
                  onChange={(e) =>
                    updateIngredient(ingredient.id, 'amount', Number(e.target.value) || 0)
                  }
                  inputProps={{ step: 0.1 }}
                />
                <Autocomplete
                  freeSolo
                  autoHighlight
                  selectOnFocus
                  handleHomeEndKeys
                  options={unitCatalog.options}
                  inputValue={ingredient.unit}
                  value={ingredient.unit}
                  onInputChange={(_event, newInputValue) =>
                    updateIngredient(ingredient.id, 'unit', newInputValue)
                  }
                  onChange={(_event, newValue) => {
                    const unit = typeof newValue === 'string' ? newValue : '';
                    updateIngredient(ingredient.id, 'unit', unit);
                    void unitCatalog.remember(unit);
                  }}
                  onBlur={() => void unitCatalog.remember(ingredient.unit)}
                  renderOption={forgettableOption(unitCatalog, 'add.forgetUnitAria')}
                  renderInput={(params) => (
                    <TextField
                      {...params}
                      label={t('add.unit')}
                      placeholder={t('add.unitPlaceholder')}
                    />
                  )}
                />
                <Box sx={{ display: 'flex', justifyContent: 'flex-end', gridColumn: { xs: '1 / -1', sm: 'auto' } }}>
                  <IconButton
                    aria-label={t('add.moveIngredientUp', { number: index + 1 })}
                    disabled={index === 0}
                    onClick={(event) => moveIngredient(index, -1, event.currentTarget)}
                  >
                    <ArrowUpwardIcon />
                  </IconButton>
                  <IconButton
                    aria-label={t('add.moveIngredientDown', { number: index + 1 })}
                    disabled={index === ingredients.length - 1}
                    onClick={(event) => moveIngredient(index, 1, event.currentTarget)}
                  >
                    <ArrowDownwardIcon />
                  </IconButton>
                  <IconButton
                    color="error"
                    onClick={() => removeIngredient(ingredient.id)}
                  >
                    <DeleteIcon />
                  </IconButton>
                </Box>
              </Box>
            ))}
          </Stack>
        </Grid>

        {calorieSettings.calorieTracking ? (
          <Grid item xs={12}>
            <Box sx={{ display: 'flex', gap: 2, alignItems: 'flex-start', flexWrap: 'wrap' }}>
              <TextField
                label={t('calories.label')}
                value={calories}
                onChange={(e) => setCalories(e.target.value)}
                error={parseCaloriesInput(calories) === null}
                helperText={
                  parseCaloriesInput(calories) === null
                    ? t('calories.invalid')
                    : t('calories.help')
                }
                inputProps={{ inputMode: 'numeric', max: MAX_SERVING_CALORIES }}
                sx={{ flex: 1, minWidth: 220 }}
              />
              {aiFeatures.calorie_estimate ? (
                <Button
                  variant="outlined"
                  sx={{ mt: 1, gap: 1 }}
                  disabled={estimating}
                  onClick={() => void estimateCalories()}
                >
                  {estimating ? t('calories.counting') : t('calories.count')}
                  <AiBadge />
                </Button>
              ) : null}
            </Box>
            {calorieNotice ? (
              <Alert
                severity={calorieNotice.severity}
                sx={{ mt: 1 }}
                onClose={() => setCalorieNotice(null)}
              >
                {calorieNotice.message}
              </Alert>
            ) : null}
          </Grid>
        ) : null}

        {/* Instructions */}
        <Grid item xs={12}>
          <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 2 }}>
            <Typography variant="h6">{t('add.instructions')}</Typography>
            <Button
              startIcon={<AddIcon />}
              onClick={addInstruction}
              variant="outlined"
              size="small"
            >
              {t('add.addStep')}
            </Button>
          </Box>

          <Stack spacing={2}>
            {instructions.map((instruction, index) => (
              <Box
                key={instruction.id}
                sx={{
                  display: 'flex',
                  gap: 2,
                  alignItems: 'flex-start',
                }}
              >
                <Box
                  sx={{
                    minWidth: 32,
                    height: 32,
                    borderRadius: '50%',
                    bgcolor: 'primary.main',
                    color: 'primary.contrastText',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    mt: 1,
                    fontWeight: 'bold',
                  }}
                >
                  {index + 1}
                </Box>
                <Box sx={{ flexGrow: 1, minWidth: 0 }}>
                  <TextField
                    fullWidth
                    multiline
                    rows={2}
                    value={instruction.text}
                    inputRef={(input: HTMLTextAreaElement | null) => {
                      if (input) instructionInputs.current.set(instruction.id, input);
                      else instructionInputs.current.delete(instruction.id);
                    }}
                    onChange={(e) => updateInstruction(instruction.id, e.target.value)}
                    placeholder={t('add.stepPlaceholder', { number: index + 1 })}
                  />
                  <Box
                    role="group"
                    aria-label={t('timer.stepTimersAria', { number: index + 1 })}
                    sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, mt: 1 }}
                  >
                    {instruction.timers.map((timer, timerIndex) => (
                      <Chip
                        key={`${timerIndex}-${timer.text ?? ''}-${timer.seconds}`}
                        size="small"
                        icon={<TimerOutlinedIcon />}
                        label={timerChipLabel(timer)}
                        variant="outlined"
                        color="secondary"
                        onClick={() => setTimerEditor({ stepId: instruction.id, index: timerIndex })}
                        onDelete={() => removeTimer(instruction.id, timerIndex)}
                        aria-label={t('timer.editAria', { duration: timerChipLabel(timer) })}
                      />
                    ))}
                    <Button
                      size="small"
                      startIcon={<AlarmAddIcon />}
                      onClick={() => setTimerEditor({ stepId: instruction.id, index: null })}
                      aria-label={t('timer.addToStepAria', { number: index + 1 })}
                    >
                      {t('timer.add')}
                    </Button>
                  </Box>
                </Box>
                <IconButton
                  color="error"
                  onClick={() => removeInstruction(instruction.id)}
                  sx={{ mt: 1 }}
                >
                  <DeleteIcon />
                </IconButton>
              </Box>
            ))}
          </Stack>
        </Grid>

        {/* Tags */}
        <Grid item xs={12}>
          <Typography variant="h6" gutterBottom>
            {t('add.tags')}
          </Typography>
          <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
            {tags.map((tag) => (
              <Chip
                key={tag}
                label={capitalize(tag)}
                onDelete={() => handleRemoveTag(tag)}
                color="primary"
                variant="outlined"
              />
            ))}
          </Box>
          <Box sx={{ display: 'flex', gap: 1 }}>
            <Autocomplete
              freeSolo
              autoHighlight
              selectOnFocus
              handleHomeEndKeys
              fullWidth
              size="small"
              // Tags already on this recipe are not worth suggesting again.
              options={tagCatalog.options.filter(
                (option) => !tags.some((tag) => tag.toLowerCase() === option.toLowerCase())
              )}
              inputValue={tagInput}
              value={tagInput}
              onInputChange={(_event, newInputValue) => setTagInput(newInputValue)}
              onChange={(_event, newValue) => {
                if (typeof newValue !== 'string') return;
                const tag = newValue.trim();
                if (!tag || tags.some((existing) => existing.toLowerCase() === tag.toLowerCase())) {
                  return;
                }
                setTags([...tags, tag]);
                setTagInput('');
              }}
              renderOption={forgettableOption(tagCatalog, 'add.forgetTagAria')}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t('add.addTagLabel')}
                  placeholder={t('add.tagPlaceholder')}
                  onKeyDown={(e) => {
                    // Only add on Enter when no suggestion is highlighted; otherwise
                    // Autocomplete's own selection handles it.
                    if (e.key === 'Enter' && !(e.target as HTMLInputElement).getAttribute('aria-activedescendant')) {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                />
              )}
            />
            <Button
              variant="outlined"
              onClick={handleAddTag}
              disabled={!tagInput.trim()}
            >
              {t('common.add')}
            </Button>
          </Box>
        </Grid>

        {/* Serve with */}
        <Grid item xs={12}>
          <Typography variant="h6">{t('add.servedWith')}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {t('add.servedWithHelp')}
          </Typography>
          {servedWith.length > 0 ? (
            <Box sx={{ display: 'flex', gap: 1, mb: 2, flexWrap: 'wrap' }}>
              {servedWith.map((link, index) => (
                <Chip
                  key={'url' in link ? `url:${link.url}` : `recipe:${link.recipeId}`}
                  icon={'url' in link ? <LinkIcon /> : <RestaurantMenuIcon />}
                  label={link.title}
                  title={'url' in link ? link.url : undefined}
                  onDelete={() => removeLink(index)}
                  color="primary"
                  variant="outlined"
                />
              ))}
            </Box>
          ) : null}
          <Stack spacing={2}>
            <Autocomplete
              size="small"
              autoHighlight
              options={linkableRecipes.filter((recipe) => !linkedRecipeIds.has(recipe.id))}
              getOptionLabel={(option) => option.title}
              isOptionEqualToValue={(option, value) => option.id === value.id}
              noOptionsText={t('add.servedWithNoRecipes')}
              value={null}
              inputValue={linkRecipeInput}
              onInputChange={(_event, newInputValue, reason) => {
                if (reason !== 'reset') setLinkRecipeInput(newInputValue);
              }}
              onChange={(_event, recipe) => addRecipeLink(recipe)}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label={t('add.servedWithRecipe')}
                  placeholder={t('add.servedWithRecipePlaceholder')}
                />
              )}
            />
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 3fr) minmax(0, 2fr) auto' },
                gap: 1,
                alignItems: 'start',
              }}
            >
              <TextField
                size="small"
                type="url"
                label={t('add.servedWithUrl')}
                placeholder="https://"
                value={linkUrl}
                onChange={(e) => {
                  setLinkUrl(e.target.value);
                  setLinkUrlInvalid(false);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addUrlLink();
                  }
                }}
                error={linkUrlInvalid}
                helperText={linkUrlInvalid ? t('add.servedWithUrlInvalid') : undefined}
              />
              <TextField
                size="small"
                label={t('add.servedWithUrlTitle')}
                value={linkTitle}
                onChange={(e) => setLinkTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addUrlLink();
                  }
                }}
              />
              <Button variant="outlined" onClick={addUrlLink} disabled={!linkUrl.trim()}>
                {t('add.servedWithAddLink')}
              </Button>
            </Box>
          </Stack>
        </Grid>

        {/* Personal rating and notes */}
        <Grid item xs={12}>
          <Typography variant="h6" gutterBottom>
            {t('add.personal')}
          </Typography>
          <Stack spacing={2}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
              <Typography component="legend" variant="body2" color="text.secondary">
                {t('add.rating')}
              </Typography>
              <Rating
                name="recipe-rating"
                value={rating}
                onChange={(_event, value) => setRating(value)}
              />
            </Box>
            <TextField
              label={t('add.notes')}
              placeholder={t('add.notesPlaceholder')}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              multiline
              minRows={2}
              fullWidth
              inputProps={{ maxLength: 10000 }}
            />
          </Stack>
        </Grid>

        {/* Submit Button */}
        <Grid item xs={12}>
          <Box sx={{ display: 'flex', gap: 2, justifyContent: 'flex-end', mt: 2 }}>
            <Button variant="outlined" onClick={onCancel} disabled={isSubmitting}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" variant="contained" disabled={isSubmitting} size="large">
              {isSubmitting ? submittingLabel : submitLabel}
            </Button>
          </Box>
        </Grid>
      </Grid>
      <TimerEditDialog
        open={Boolean(editingStep)}
        mode="define"
        title={editingTimer ? t('timer.editTitle') : t('timer.addTitle')}
        initial={editingTimer}
        onClose={() => setTimerEditor(null)}
        onSave={saveTimer}
      />
    </form>
  );
}
