'use client';

import {
  Alert,
  Box,
  Button,
  Dialog,
  Link,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import NextLink from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from '../i18n/LanguageProvider';
import {
  describeMissingFields,
  readMissingFields,
  saveImportDraft,
  type ImportInfo,
  type ImportedRecipeDraft,
  type MissingField,
} from '../lib/importDraft';
import type { TranslationKey } from '../i18n/translations';
import { RecipeThumbnail } from './RecipeThumbnail';
import { AiBadge } from './AiBadge';
import { ImportReportDialog } from './ImportReportDialog';

type Props = {
  open: boolean;
  onClose: () => void;
  /** A link shared to the app; it is fetched as soon as the dialog opens. */
  initialUrl?: string;
  /** Pre-fills the address without fetching it, e.g. the source of a recipe being edited. */
  defaultUrl?: string;
  /**
   * Importing again while editing a recipe: the draft is handed back to replace the form's
   * content instead of opening the add page.
   */
  onReplace?: (draft: ImportedRecipeDraft, info: ImportInfo) => void;
  /** The recipe being edited, which is not reported as a duplicate of itself. */
  recipeId?: string;
};

const ERROR_CODES = [
  'invalid_url',
  'blocked_address',
  'fetch_failed',
  'too_large',
  'unsupported_content',
  'no_recipe_found',
  'rate_limited',
  'access_denied',
  'client_rendered',
  'ai_unavailable',
  'video_unavailable',
  'youtube_unavailable',
  'youtube_quota',
  'insufficient_description',
] as const;

type VideoInfo = { title: string; channelTitle: string; thumbnailUrl?: string };

type ImportMeta = {
  aiUsed?: boolean;
  aiAvailable?: boolean;
  source?: string;
  method?: string;
  video?: VideoInfo;
  missing?: unknown;
  duplicate?: { id: string; title: string };
  aiConfirmationRequired?: boolean;
  aiCredits?: number;
};

/** What the server said about a YouTube link: the video, and whether AI needs a go-ahead. */
type YouTubeState = {
  video?: VideoInfo;
  /** Credits the AI step costs; set while waiting for the user to confirm it. */
  confirmCredits?: number;
  fromWebsite: boolean;
  duplicate?: { id: string; title: string };
};

function errorKey(code: unknown): TranslationKey {
  const known = ERROR_CODES.find((candidate) => candidate === code);
  return (known ? `urlImport.error.${known}` : 'urlImport.error.generic') as TranslationKey;
}

/**
 * Reads a recipe published on another website and hands the result to the add page
 * as a draft, so nothing is stored until the user has reviewed it.
 */
export function ImportFromUrlDialog({ open, onClose, initialUrl, defaultUrl, onReplace, recipeId }: Props) {
  const { t } = useTranslation();
  const router = useRouter();
  const [url, setUrl] = useState('');
  const [draft, setDraft] = useState<ImportedRecipeDraft | null>(null);
  const [aiUsed, setAiUsed] = useState(false);
  const [aiAvailable, setAiAvailable] = useState(false);
  const [retryingWithAi, setRetryingWithAi] = useState(false);
  const [aiRequested, setAiRequested] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** Error code of the last failed fetch, sent along when the user reports it. */
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [reportOpen, setReportOpen] = useState(false);
  const [youTube, setYouTube] = useState<YouTubeState | null>(null);
  const [missing, setMissing] = useState<MissingField[]>([]);

  const showError = (code: string) => {
    setErrorCode(/^[a-z_]{1,64}$/.test(code) ? code : 'generic');
    setError(t(errorKey(code)));
  };

  const clearError = () => {
    setError(null);
    setErrorCode(null);
  };

  const reset = () => {
    setUrl('');
    setDraft(null);
    setAiUsed(false);
    setAiAvailable(false);
    setAiRequested(false);
    setYouTube(null);
    setMissing([]);
    clearError();
  };

  const close = () => {
    if (loading) return;
    reset();
    onClose();
  };

  /**
   * With `forceAi` the user asked the AI to read the page again because the regular result
   * looked wrong; if that fails, the regular draft stays so nothing is lost. With `useAi`
   * the user agreed to let AI read a YouTube video's description.
   */
  const fetchDraft = async (target: string = url, { forceAi = false, useAi = false } = {}) => {
    const trimmed = target.trim();
    if (!trimmed) return;

    setLoading(true);
    setRetryingWithAi(forceAi || useAi);
    clearError();
    if (!forceAi) setDraft(null);
    if (!forceAi && !useAi) setYouTube(null);
    try {
      const res = await fetch('/api/recipes/from-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: trimmed,
          ...(forceAi ? { forceAi: true } : {}),
          ...(useAi ? { useAi: true } : {}),
        }),
      });
      const json = (await res.json().catch(() => ({}))) as {
        success?: boolean;
        data?: ImportedRecipeDraft | null;
        meta?: ImportMeta;
        code?: string;
      };
      const meta = json.meta ?? {};

      if (res.ok && json.success && meta.source === 'youtube') {
        setYouTube({
          video: meta.video,
          confirmCredits: meta.aiConfirmationRequired ? (meta.aiCredits ?? 1) : undefined,
          fromWebsite: meta.method === 'youtube-website',
          duplicate: meta.duplicate?.id === recipeId ? undefined : meta.duplicate,
        });
        if (meta.aiConfirmationRequired) return;
      }

      if (!res.ok || !json.success || !json.data) {
        showError(typeof json.code === 'string' ? json.code : 'generic');
        return;
      }

      setDraft(json.data);
      setAiUsed(meta.aiUsed === true);
      setAiAvailable(meta.aiAvailable === true);
      setAiRequested(forceAi);
      setMissing(readMissingFields(meta.missing));
    } catch {
      showError('fetch_failed');
    } finally {
      setLoading(false);
      setRetryingWithAi(false);
    }
  };

  // Fetch a shared link once per opening; StrictMode's double effects must not import twice.
  const autoFetched = useRef<string | null>(null);
  useEffect(() => {
    if (!open) {
      autoFetched.current = null;
      return;
    }
    if (initialUrl && autoFetched.current !== initialUrl) {
      autoFetched.current = initialUrl;
      setUrl(initialUrl);
      void fetchDraft(initialUrl);
    } else if (defaultUrl && autoFetched.current === null) {
      autoFetched.current = '';
      setUrl(defaultUrl);
    }
    // fetchDraft only reads stable setters and `t`; re-running on it would refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialUrl]);

  const continueToForm = () => {
    if (!draft) return;
    const info: ImportInfo = { method: 'url', aiUsed, ...(missing.length > 0 ? { missing } : {}) };
    if (onReplace) {
      onReplace(draft, info);
      onClose();
      reset();
      return;
    }
    saveImportDraft(draft, info);
    onClose();
    reset();
    router.push('/recipes/add');
  };

  return (
    <Dialog open={open} onClose={close} fullWidth maxWidth="sm">
      <DialogTitle sx={{ pr: 6 }}>
        {t(onReplace ? 'urlImport.reimportTitle' : 'urlImport.title')}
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
          <Alert severity="error" sx={{ mb: 2 }} onClose={clearError}>
            {error}
            <Box>
              <Button
                color="inherit"
                size="small"
                onClick={() => setReportOpen(true)}
                sx={{ mt: 0.5, ml: -1, textDecoration: 'underline' }}
              >
                {t('importReport.button')}
              </Button>
            </Box>
          </Alert>
        ) : null}

        <DialogContentText sx={{ mb: 2 }}>{t(onReplace ? 'urlImport.reimportBody' : 'urlImport.body')}</DialogContentText>

        <TextField
          autoFocus
          fullWidth
          type="url"
          label={t('urlImport.urlLabel')}
          placeholder="https://"
          value={url}
          disabled={loading}
          onChange={(e) => {
            setUrl(e.target.value);
            setDraft(null);
            setYouTube(null);
            setMissing([]);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !loading) {
              e.preventDefault();
              void fetchDraft();
            }
          }}
        />

        {youTube?.video ? (
          <Stack direction="row" spacing={2} alignItems="flex-start" sx={{ mt: 3 }}>
            <RecipeThumbnail imageUrl={youTube.video.thumbnailUrl} alt={youTube.video.title} size={56} />
            <Box sx={{ minWidth: 0 }}>
              <Typography variant="subtitle2" component="p">
                {youTube.video.title}
              </Typography>
              <Typography variant="body2" color="text.secondary">
                {t('urlImport.youtube.video', { channel: youTube.video.channelTitle })}
              </Typography>
            </Box>
          </Stack>
        ) : null}

        {youTube?.duplicate ? (
          <Alert severity="warning" sx={{ mt: 2 }}>
            {t('urlImport.duplicate', { title: youTube.duplicate.title })}{' '}
            <Link component={NextLink} href={`/recipes/${encodeURIComponent(youTube.duplicate.id)}`} color="inherit">
              {t('urlImport.duplicateOpen')}
            </Link>
          </Alert>
        ) : null}

        {youTube?.confirmCredits != null && !draft ? (
          <Alert severity="info" sx={{ mt: 2 }}>
            {t('urlImport.youtube.aiConfirm', { credits: youTube.confirmCredits })}
            <Box>
              <Button
                size="small"
                startIcon={<AutoAwesomeIcon />}
                disabled={loading}
                onClick={() => void fetchDraft(url, { useAi: true })}
                sx={{ mt: 1 }}
              >
                {retryingWithAi ? t('urlImport.youtube.readingWithAi') : t('urlImport.youtube.readWithAi')}
                <AiBadge />
              </Button>
            </Box>
          </Alert>
        ) : null}

        {draft ? (
          <Stack spacing={0.5} sx={{ mt: 3 }}>
            <Stack direction="row" spacing={2} alignItems="flex-start">
              <RecipeThumbnail imageUrl={draft.imageUrl} alt={draft.title} size={72} />
              <Box>
                <Typography variant="h6" component="p">
                  {draft.title}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {t('urlImport.summary', {
                    ingredients: draft.ingredients.length,
                    steps: draft.instructions.length,
                  })}
                </Typography>
              </Box>
            </Stack>
            <Alert severity={aiUsed ? 'warning' : 'info'} sx={{ mt: 1 }}>
              {t(
                youTube && aiUsed
                  ? 'urlImport.youtube.aiNotice'
                  : youTube?.fromWebsite
                    ? 'urlImport.youtube.websiteFound'
                    : aiRequested
                      ? 'urlImport.aiRequestedNotice'
                      : aiUsed
                        ? 'urlImport.aiNotice'
                        : 'urlImport.reviewHint'
              )}
            </Alert>
            {missing.length > 0 ? (
              <Alert severity="warning" sx={{ mt: 1 }}>
                {t('urlImport.missing', { fields: describeMissingFields(missing, t) })}
              </Alert>
            ) : null}
            {aiAvailable && !aiUsed ? (
              <Stack direction="row" spacing={1} alignItems="center" sx={{ pt: 1 }} flexWrap="wrap">
                <Typography variant="body2" color="text.secondary" sx={{ flex: 1, minWidth: 180 }}>
                  {t('urlImport.retryWithAiHint')}
                </Typography>
                <Button
                  size="small"
                  startIcon={<AutoAwesomeIcon />}
                  disabled={loading}
                  onClick={() => void fetchDraft(url, { forceAi: true })}
                >
                  {retryingWithAi ? t('urlImport.retryingWithAi') : t('urlImport.retryWithAi')}
                  <AiBadge />
                </Button>
              </Stack>
            ) : null}
          </Stack>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={close} disabled={loading}>
          {t('common.cancel')}
        </Button>
        {draft ? (
          <Button onClick={continueToForm} variant="contained" disabled={loading}>
            {t(onReplace ? 'urlImport.replace' : 'urlImport.continue')}
          </Button>
        ) : youTube?.confirmCredits != null ? null : (
          <Button onClick={() => void fetchDraft()} variant="contained" disabled={loading || !url.trim()}>
            {loading ? t('urlImport.fetching') : t('urlImport.fetch')}
          </Button>
        )}
      </DialogActions>
      <ImportReportDialog
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        details={{
          method: 'url',
          sourceUrl: url.trim() || undefined,
          aiUsed,
          errorCode: errorCode ?? undefined,
          draft: draft ?? undefined,
        }}
      />
    </Dialog>
  );
}
