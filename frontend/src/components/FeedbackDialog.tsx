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
  Rating,
  TextField,
  Typography,
} from '@mui/material';
import { useEffect, useState } from 'react';
import { useTranslation } from '../i18n/LanguageProvider';
import { FEEDBACK_COMMENT_MAX } from '../lib/admin';
import { isOnlineNow } from '../lib/useOnline';

type Props = {
  open: boolean;
  onClose: () => void;
};

/** Lets a user rate the app and describe what could be better or what went wrong. */
export function FeedbackDialog({ open, onClose }: Props) {
  const { t } = useTranslation();
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setRating(null);
    setComment('');
    setSending(false);
    setSent(false);
    setError(null);
  }, [open]);

  const handleSend = async () => {
    if (!rating || sending) return;
    if (!isOnlineNow()) {
      setError(t('feedback.offline'));
      return;
    }
    setSending(true);
    setError(null);
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rating,
          comment: comment.trim() || undefined,
          page: window.location.pathname,
          userAgent: navigator.userAgent,
        }),
      });
      if (!res.ok) throw new Error(`Feedback failed with ${res.status}`);
      setSent(true);
    } catch {
      setError(t('feedback.error'));
    } finally {
      setSending(false);
    }
  };

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm" aria-labelledby="feedback-dialog-title">
      <DialogTitle id="feedback-dialog-title">{t('feedback.title')}</DialogTitle>
      {sent ? (
        <>
          <DialogContent>
            <Alert severity="success">{t('feedback.thanks')}</Alert>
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
            <DialogContentText sx={{ mb: 2 }}>{t('feedback.intro')}</DialogContentText>
            <Box sx={{ mb: 2 }}>
              <Typography component="legend" variant="subtitle2" id="feedback-rating-label">
                {t('feedback.ratingLabel')}
              </Typography>
              <Rating
                name="feedback-rating"
                size="large"
                value={rating}
                onChange={(_event, value) => setRating(value)}
                getLabelText={(value) => t('feedback.starLabel', { count: value })}
              />
            </Box>
            <TextField
              label={t('feedback.commentLabel')}
              helperText={`${t('feedback.commentHelp')} ${comment.length}/${FEEDBACK_COMMENT_MAX}`}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              inputProps={{ maxLength: FEEDBACK_COMMENT_MAX }}
              multiline
              minRows={4}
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
            <Button variant="contained" onClick={handleSend} disabled={!rating || sending}>
              {sending ? t('feedback.sending') : t('feedback.send')}
            </Button>
          </DialogActions>
        </>
      )}
    </Dialog>
  );
}
