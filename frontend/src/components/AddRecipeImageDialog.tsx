'use client';

import {
  Alert,
  Box,
  Button,
  ButtonBase,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import CloseIcon from '@mui/icons-material/Close';
import ImageSearchIcon from '@mui/icons-material/ImageSearch';
import UploadIcon from '@mui/icons-material/UploadFileOutlined';
import { useRef, useState } from 'react';
import { useTranslation } from '../i18n/LanguageProvider';
import type { TranslationKey } from '../i18n/translations';
import {
  RECIPE_IMAGE_TYPES,
  findRecipeImages,
  isDisplayableImageUrl,
  uploadRecipeImage,
  type ImageSearchRecipe,
  type ImageSuggestion,
} from '../lib/recipeImage';
import { useOnline } from '../lib/useOnline';
import { AiBadge } from './AiBadge';

type Props = {
  open: boolean;
  recipe: ImageSearchRecipe;
  /** The AI web search is enabled for this user; without it only the source page is checked. */
  aiAvailable: boolean;
  onClose: () => void;
  /** Stores the chosen photo on the recipe; a rejection keeps the dialog open with an error. */
  onSave: (imageUrl: string) => Promise<void>;
};

const SEARCH_ERROR_CODES = ['no_image_found', 'rate_limited', 'ai_unavailable', 'ai_not_entitled', 'network'] as const;
const UPLOAD_ERROR_CODES = ['unsupported_type', 'too_large', 'empty'] as const;

function searchErrorKey(code: string): TranslationKey {
  const known = SEARCH_ERROR_CODES.find((candidate) => candidate === code);
  return (known ? `imageSearch.error.${known}` : 'imageSearch.error.generic') as TranslationKey;
}

function uploadErrorKey(code: string): TranslationKey {
  const known = UPLOAD_ERROR_CODES.find((candidate) => candidate === code);
  return (known ? `add.imageError.${known}` : 'add.imageError.generic') as TranslationKey;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/**
 * Quick way to give a recipe without a picture a photo: existing photos of the dish found
 * on its source page or by an AI web search (nothing is generated), a pasted image link, or
 * an upload. The chosen photo is stored as a link, just like an imported one.
 */
export function AddRecipeImageDialog({ open, recipe, aiAvailable, onClose, onSave }: Props) {
  const { t } = useTranslation();
  const online = useOnline();
  const fileInput = useRef<HTMLInputElement>(null);
  const [suggestions, setSuggestions] = useState<ImageSuggestion[] | null>(null);
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [link, setLink] = useState('');
  const [searching, setSearching] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const busy = searching || uploading || saving;
  const canSearch = online && (aiAvailable || Boolean(recipe.sourceUrl));
  const trimmedLink = link.trim();
  const linkInvalid = trimmedLink !== '' && !isDisplayableImageUrl(trimmedLink);
  const chosen = trimmedLink ? (linkInvalid ? null : trimmedLink) : selected;
  const visible = (suggestions ?? []).filter((suggestion) => !broken.has(suggestion.imageUrl));

  const reset = () => {
    setSuggestions(null);
    setBroken(new Set());
    setSelected(null);
    setLink('');
    setError(null);
  };

  const close = () => {
    if (busy) return;
    reset();
    onClose();
  };

  const search = async () => {
    setSearching(true);
    setError(null);
    try {
      const result = await findRecipeImages(recipe);
      if ('suggestions' in result) {
        setSuggestions(result.suggestions);
        setBroken(new Set());
        if (result.suggestions.length === 0) setError(t('imageSearch.error.no_image_found'));
      } else {
        setError(t(searchErrorKey(result.errorCode)));
      }
    } finally {
      setSearching(false);
    }
  };

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const result = await uploadRecipeImage(file);
      if ('url' in result) {
        setLink('');
        await save(result.url);
      } else {
        setError(t(uploadErrorKey(result.errorCode)));
      }
    } finally {
      setUploading(false);
    }
  };

  const save = async (imageUrl: string) => {
    setSaving(true);
    setError(null);
    try {
      await onSave(imageUrl);
      reset();
      onClose();
    } catch {
      setError(t('imageSearch.error.save'));
    } finally {
      setSaving(false);
    }
  };

  const markBroken = (imageUrl: string) => {
    setBroken((current) => new Set(current).add(imageUrl));
    if (selected === imageUrl) setSelected(null);
  };

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
      <DialogTitle sx={{ pr: 6 }}>
        {t('imageSearch.title')}
        <IconButton
          aria-label={t('common.close')}
          onClick={close}
          disabled={busy}
          sx={{ position: 'absolute', right: 8, top: 8 }}
        >
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>
        {error ? (
          <Alert severity="error" sx={{ mb: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        ) : null}

        <DialogContentText sx={{ mb: 2 }}>{t('imageSearch.body', { title: recipe.title })}</DialogContentText>

        <Stack spacing={2}>
          {canSearch ? (
            <Box>
              <Button
                variant="outlined"
                startIcon={searching ? <CircularProgress size={18} /> : <ImageSearchIcon />}
                disabled={busy}
                onClick={() => void search()}
              >
                {searching
                  ? t('imageSearch.searching')
                  : suggestions
                    ? t('imageSearch.searchAgain')
                    : t('imageSearch.search')}
                {aiAvailable ? <AiBadge /> : null}
              </Button>
            </Box>
          ) : null}

          {visible.length > 0 ? (
            <Box
              role="listbox"
              aria-label={t('imageSearch.suggestions')}
              sx={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))', gap: 1.5 }}
            >
              {visible.map((suggestion) => {
                const isSelected = !trimmedLink && selected === suggestion.imageUrl;
                const label = suggestion.pageTitle || hostOf(suggestion.pageUrl);
                return (
                  <ButtonBase
                    key={suggestion.imageUrl}
                    role="option"
                    aria-selected={isSelected}
                    aria-label={label}
                    disabled={busy}
                    onClick={() => {
                      setLink('');
                      setSelected(suggestion.imageUrl);
                    }}
                    sx={{
                      position: 'relative',
                      display: 'block',
                      textAlign: 'left',
                      borderRadius: 2,
                      overflow: 'hidden',
                      border: 2,
                      borderColor: isSelected ? 'primary.main' : 'divider',
                    }}
                  >
                    <Box
                      component="img"
                      src={suggestion.imageUrl}
                      alt=""
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      onError={() => markBroken(suggestion.imageUrl)}
                      sx={{ display: 'block', width: '100%', aspectRatio: '4 / 3', objectFit: 'cover' }}
                    />
                    <Typography variant="caption" noWrap component="p" sx={{ px: 1, py: 0.5 }}>
                      {suggestion.origin === 'source' ? t('imageSearch.fromSource') : hostOf(suggestion.pageUrl)}
                    </Typography>
                    {isSelected ? (
                      <CheckCircleIcon
                        color="primary"
                        sx={{ position: 'absolute', top: 6, right: 6, bgcolor: 'background.paper', borderRadius: '50%' }}
                      />
                    ) : null}
                  </ButtonBase>
                );
              })}
            </Box>
          ) : null}
          {visible.length > 0 ? (
            <Typography variant="caption" color="text.secondary">
              {t('imageSearch.rightsNotice')}
            </Typography>
          ) : null}

          <TextField
            label={t('imageSearch.linkLabel')}
            placeholder="https://"
            value={link}
            disabled={busy}
            onChange={(e) => setLink(e.target.value)}
            error={linkInvalid}
            helperText={linkInvalid ? t('imageSearch.linkInvalid') : t('imageSearch.linkHelp')}
            fullWidth
          />
          {chosen && trimmedLink ? (
            <Box
              component="img"
              src={chosen}
              alt={t('imageSearch.previewAlt')}
              referrerPolicy="no-referrer"
              sx={{ maxWidth: '100%', maxHeight: 220, borderRadius: 2, objectFit: 'contain', alignSelf: 'flex-start' }}
            />
          ) : null}

          <input
            ref={fileInput}
            type="file"
            accept={RECIPE_IMAGE_TYPES.join(',')}
            hidden
            data-testid="add-image-upload-input"
            onChange={(e) => {
              void upload(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <Box>
            <Button
              startIcon={<UploadIcon />}
              disabled={busy || !online}
              onClick={() => fileInput.current?.click()}
            >
              {uploading ? t('add.imageUploading') : t('add.imageUpload')}
            </Button>
          </Box>
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" disabled={busy || !chosen} onClick={() => chosen && void save(chosen)}>
          {saving ? t('imageSearch.saving') : t('imageSearch.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
