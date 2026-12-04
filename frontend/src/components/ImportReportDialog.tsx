'use client';

import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  TextField,
} from '@mui/material';
import { useEffect, useState } from 'react';
import { useTranslation } from '../i18n/LanguageProvider';
import { FEEDBACK_COMMENT_MAX } from '../lib/admin';
import type { ImportedRecipeDraft } from '../lib/importDraft';
import { isOnlineNow } from '../lib/useOnline';

/** What is sent automatically with the user's optional comment. */
export type ImportReportDetails = {
  method: 'url' | 'photo';
  sourceUrl?: string;
  aiUsed?: boolean;
  /** The reason a failed import gave, e.g. `no_recipe_found`. */
  errorCode?: string;
  /** The recipe exactly as the importer produced it, before the user edited anything. */
  draft?: ImportedRecipeDraft;
};

type Props = {
  open: boolean;
  onClose: () => void;
  details: ImportReportDetails;
};

/** Tells the admin that an import did not work as expected, with the import attached. */
export function ImportReportDialog({ open, onClose, details }: Props) {
  const { t } = useTranslation();
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setComment('');
    setSending(false);
    setSent(false);
    setError(null);
  }, [open]);

  const handleSend = async () => {
    if (sending) return;
    if (!isOnlineNow()) {
      setError(t('importReport.offline'));
      return;
    }
    setSending(true);
    setError(null);
    try {
      const res = await fetch('/api/import-reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...details, comment: comment.trim() || undefined }),
      });
      if (!res.ok) throw new Error(`Import report failed with ${res.status}`);
      setSent(true);
    } catch {
      setError(t('importReport.error'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="import-report-title">
      <DialogTitle id="import-report-title">{t('importReport.title')}</DialogTitle>
      {sent ? (
        <>
          <DialogContent>
            <Alert severity="success">{t('importReport.thanks')}</Alert>
          </DialogContent>
          <DialogActions>
            <Button variant="contained" onClick={onClose}>
              {t('common.close')}
            </Button>
          </DialogActions>
        </>
      ) : (
        <>
          <DialogContent>
            <DialogContentText sx={{ mb: 2 }}>
              {t(details.draft ? 'importReport.intro' : 'importReport.introFailed')}
            </DialogContentText>
            <TextField
              autoFocus
              label={t('importReport.commentLabel')}
              helperText={`${t('importReport.commentHelp')} ${comment.length}/${FEEDBACK_COMMENT_MAX}`}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              inputProps={{ maxLength: FEEDBACK_COMMENT_MAX }}
              multiline
              minRows={3}
              fullWidth
            />
            {error ? (
              <Alert severity="error" sx={{ mt: 2 }}>
                {error}
              </Alert>
            ) : null}
          </DialogContent>
          <DialogActions>
            <Button onClick={onClose}>{t('common.cancel')}</Button>
            <Button variant="contained" onClick={handleSend} disabled={sending}>
              {sending ? t('importReport.sending') : t('importReport.send')}
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
