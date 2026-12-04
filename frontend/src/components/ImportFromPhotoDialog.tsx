'use client';

import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Stack,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import PhotoCameraIcon from '@mui/icons-material/PhotoCameraOutlined';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../i18n/LanguageProvider';
import type { TranslationKey } from '../i18n/translations';
import { saveImportDraft, type ImportedRecipeDraft } from '../lib/importDraft';
import { prepareRecipePhoto, readRecipeFromPhoto } from '../lib/recipePhoto';
import { AiBadge } from './AiBadge';

type Props = {
  open: boolean;
  onClose: () => void;
};

const ERROR_CODES = [
  'unsupported_type',
  'too_large',
  'empty',
  'no_recipe_found',
  'rate_limited',
  'ai_unavailable',
  'ai_not_entitled',
  'network',
] as const;

function errorKey(code: string): TranslationKey {
  const known = ERROR_CODES.find((candidate) => candidate === code);
  return (known ? `photoImport.error.${known}` : 'photoImport.error.generic') as TranslationKey;
}

/**
 * AI feature: the user photographs a recipe (e.g. in a cookbook), the AI reads it and the
 * result goes to the add page as a draft, so nothing is stored until it has been reviewed.
 */
export function ImportFromPhotoDialog({ open, onClose }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const fileInput = useRef<HTMLInputElement>(null);
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [draft, setDraft] = useState<ImportedRecipeDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview]
  );

  const reset = () => {
    setPhoto(null);
    setPreview(null);
    setDraft(null);
    setError(null);
  };

  const close = () => {
    if (loading) return;
    reset();
    onClose();
  };

  const pickPhoto = async (file: File | undefined) => {
    if (!file) return;
    setError(null);
    setDraft(null);
    const prepared = await prepareRecipePhoto(file);
    setPhoto(prepared);
    setPreview(typeof URL.createObjectURL === 'function' ? URL.createObjectURL(prepared) : null);
  };

  const readPhoto = async () => {
    if (!photo) return;
    setLoading(true);
    setError(null);
    try {
      const result = await readRecipeFromPhoto(photo);
      if ('draft' in result) setDraft(result.draft);
      else setError(t(errorKey(result.errorCode)));
    } finally {
      setLoading(false);
    }
  };

  const continueToForm = () => {
    if (!draft) return;
    saveImportDraft(draft, { method: 'photo', aiUsed: true });
    reset();
    onClose();
    router.push('/recipes/add');
  };

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
      <DialogTitle sx={{ pr: 6, display: 'flex', alignItems: 'center' }}>
        {t('photoImport.title')}
        <AiBadge />
        <IconButton
          aria-label={t('common.close')}
          onClick={close}
          disabled={loading}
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

        <DialogContentText sx={{ mb: 2 }}>{t('photoImport.body')}</DialogContentText>

        <input
          ref={fileInput}
          type="file"
          accept="image/*"
          hidden
          data-testid="photo-import-input"
          onChange={(e) => {
            void pickPhoto(e.target.files?.[0]);
            e.target.value = '';
          }}
        />

        <Stack spacing={2} alignItems="flex-start">
          {preview ? (
            <Box
              component="img"
              src={preview}
              alt={t('photoImport.previewAlt')}
              sx={{ maxWidth: '100%', maxHeight: 280, borderRadius: 2, objectFit: 'contain' }}
            />
          ) : null}
          <Button
            variant="outlined"
            startIcon={<PhotoCameraIcon />}
            disabled={loading}
            onClick={() => fileInput.current?.click()}
          >
            {photo ? t('photoImport.chooseAnother') : t('photoImport.choose')}
          </Button>
        </Stack>

        {draft ? (
          <Stack spacing={0.5} sx={{ mt: 3 }}>
            <Typography variant="h6" component="p">
              {draft.title}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t('urlImport.summary', {
                ingredients: draft.ingredients.length,
                steps: draft.instructions.length,
              })}
            </Typography>
            <Alert severity="warning" sx={{ mt: 1 }}>
              {t('photoImport.aiNotice')}
            </Alert>
          </Stack>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={loading}>
          {t('common.cancel')}
        </Button>
        {draft ? (
          <Button onClick={continueToForm} variant="contained">
            {t('urlImport.continue')}
          </Button>
        ) : (
          <Button onClick={() => void readPhoto()} variant="contained" disabled={loading || !photo}>
            {loading ? t('photoImport.reading') : t('photoImport.read')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
