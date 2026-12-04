'use client';

import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Container,
  IconButton,
  Link,
  LinearProgress,
  Paper,
  Rating,
  Stack,
  Tab,
  Tabs,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import RefreshIcon from '@mui/icons-material/Refresh';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppHeader } from '../../components/AppHeader';
import { ProtectedRoute } from '../../components/ProtectedRoute';
import { useTranslation } from '../../i18n/LanguageProvider';
import type { TranslationKey } from '../../i18n/translations';
import type { AdminFeedback, AdminImportReports, FeedbackEntry, ImportReportEntry } from '../../lib/admin';

type LoadState<T> =
  | { status: 'loading' }
  | { status: 'forbidden' }
  | { status: 'error' }
  | { status: 'ready'; data: T };

type AdminTab = 'feedback' | 'importReports';

const TAB_PATHS: Record<AdminTab, string> = {
  feedback: '/api/admin/feedback',
  importReports: '/api/admin/import-reports',
};

const TAB_LOAD_ERRORS: Record<AdminTab, TranslationKey> = {
  feedback: 'admin.feedback.loadError',
  importReports: 'admin.importReports.loadError',
};

const RATINGS = [5, 4, 3, 2, 1] as const;

/** Admin panel: reviewing the feedback users sent and the imports they reported. */
export default function AdminPage() {
  return (
    <ProtectedRoute>
      <AdminPanel />
    </ProtectedRoute>
  );
}

/** Loads one admin endpoint; a 403 means the signed-in user is not an admin. */
function useAdminData<T>(path: string) {
  const [state, setState] = useState<LoadState<T>>({ status: 'loading' });

  const load = useCallback(async () => {
    setState({ status: 'loading' });
    try {
      const res = await fetch(path, { cache: 'no-store' });
      if (res.status === 403) {
        setState({ status: 'forbidden' });
        return;
      }
      const body = (await res.json().catch(() => null)) as { data?: T } | null;
      if (!res.ok || !body?.data) throw new Error(`Loading ${path} failed with ${res.status}`);
      setState({ status: 'ready', data: body.data });
    } catch {
      setState({ status: 'error' });
    }
  }, [path]);

  useEffect(() => {
    void load();
  }, [load]);

  return { state, load };
}

function AdminPanel() {
  const { t } = useTranslation();
  const [tab, setTab] = useState<AdminTab>('feedback');
  const { state, load } = useAdminData<AdminFeedback | AdminImportReports>(TAB_PATHS[tab]);

  return (
    <>
      <AppHeader
        title={t('admin.title')}
        back="/settings"
        actions={
          state.status === 'forbidden' ? null : (
            <Tooltip title={t('admin.refresh')}>
              <span>
                <IconButton
                  aria-label={t('admin.refresh')}
                  onClick={() => void load()}
                  disabled={state.status === 'loading'}
                >
                  <RefreshIcon />
                </IconButton>
              </span>
            </Tooltip>
          )
        }
      />

      <Container maxWidth="md" sx={{ mt: { xs: 2, sm: 3 }, mb: 6 }}>
        {state.status === 'forbidden' ? (
          <Alert severity="warning">{t('admin.forbidden')}</Alert>
        ) : (
          <Tabs
            value={tab}
            onChange={(_event, value: AdminTab) => setTab(value)}
            variant="scrollable"
            allowScrollButtonsMobile
            sx={{ mb: 3, borderBottom: 1, borderColor: 'divider' }}
          >
            <Tab value="feedback" label={t('admin.tabs.feedback')} />
            <Tab value="importReports" label={t('admin.tabs.importReports')} />
          </Tabs>
        )}

        {state.status === 'loading' ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
            <CircularProgress aria-label={t('admin.loading')} />
          </Box>
        ) : null}

        {state.status === 'error' ? (
          <Alert
            severity="error"
            action={
              <Button color="inherit" size="small" onClick={() => void load()}>
                {t('admin.retry')}
              </Button>
            }
          >
            {t(TAB_LOAD_ERRORS[tab])}
          </Alert>
        ) : null}

        {state.status === 'ready' && tab === 'feedback' && 'summary' in state.data ? (
          <FeedbackReview data={state.data} />
        ) : null}
        {state.status === 'ready' && tab === 'importReports' && 'count' in state.data ? (
          <ImportReportsReview data={state.data} />
        ) : null}
      </Container>
    </>
  );
}

function useFormattedDate(value: string): string {
  const { locale } = useTranslation();
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale === 'pl' ? 'pl-PL' : 'en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function FeedbackReview({ data }: { data: AdminFeedback }) {
  const { t, tPlural } = useTranslation();
  const [filter, setFilter] = useState<'all' | (typeof RATINGS)[number]>('all');
  const { summary } = data;

  const items = useMemo(
    () => (filter === 'all' ? data.items : data.items.filter((item) => item.rating === filter)),
    [data.items, filter]
  );

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h5" component="h1">
          {t('admin.feedback.title')}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t('admin.feedback.intro')}
        </Typography>
      </Box>

      <Paper sx={{ p: { xs: 2, sm: 3 } }}>
        <Stack direction={{ xs: 'column', sm: 'row' }} spacing={3} sx={{ alignItems: { sm: 'center' } }}>
          <Box sx={{ textAlign: 'center', minWidth: 140 }}>
            <Typography variant="h3" component="p" sx={{ fontWeight: 800 }}>
              {summary.averageRating === null ? '–' : summary.averageRating.toFixed(1)}
            </Typography>
            <Rating value={summary.averageRating ?? 0} precision={0.1} readOnly />
            <Typography variant="body2" color="text.secondary">
              {tPlural('admin.feedback.count', summary.count)}
            </Typography>
          </Box>
          <Stack spacing={0.75} sx={{ flex: 1 }}>
            {RATINGS.map((rating) => {
              const count = summary.ratingCounts[String(rating) as keyof typeof summary.ratingCounts] ?? 0;
              return (
                <Stack key={rating} direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
                  <Typography variant="body2" sx={{ width: 24 }}>
                    {rating}★
                  </Typography>
                  <LinearProgress
                    variant="determinate"
                    value={summary.count ? (count / summary.count) * 100 : 0}
                    sx={{ flex: 1, height: 8, borderRadius: 4 }}
                    aria-label={t('admin.feedback.distributionAria', { rating, count })}
                  />
                  <Typography variant="body2" color="text.secondary" sx={{ width: 32, textAlign: 'right' }}>
                    {count}
                  </Typography>
                </Stack>
              );
            })}
          </Stack>
        </Stack>
      </Paper>

      <ToggleButtonGroup
        exclusive
        size="small"
        value={filter}
        onChange={(_event, value: typeof filter | null) => {
          if (value !== null) setFilter(value);
        }}
        aria-label={t('admin.feedback.filterAria')}
        sx={{ flexWrap: 'wrap' }}
      >
        <ToggleButton value="all">{t('admin.feedback.filterAll')}</ToggleButton>
        {RATINGS.map((rating) => (
          <ToggleButton key={rating} value={rating}>
            {rating}★
          </ToggleButton>
        ))}
      </ToggleButtonGroup>

      {items.length === 0 ? (
        <Typography color="text.secondary">{t('admin.feedback.empty')}</Typography>
      ) : (
        <Stack spacing={2} component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
          {items.map((item) => (
            <FeedbackCard key={item.id} item={item} />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

function FeedbackCard({ item }: { item: FeedbackEntry }) {
  const { t } = useTranslation();
  const formattedDate = useFormattedDate(item.createdAt);

  return (
    <Paper component="li" sx={{ p: { xs: 2, sm: 2.5 } }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <Rating
          value={item.rating}
          readOnly
          size="small"
          aria-label={t('feedback.starLabel', { count: item.rating })}
        />
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {item.userEmail ?? t('admin.feedback.unknownUser')}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {formattedDate}
        </Typography>
        {item.page ? <Chip size="small" variant="outlined" label={item.page} /> : null}
      </Stack>
      <Typography
        sx={{ mt: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
        color={item.comment ? 'text.primary' : 'text.secondary'}
        fontStyle={item.comment ? undefined : 'italic'}
      >
        {item.comment ?? t('admin.feedback.noComment')}
      </Typography>
      {item.userAgent ? (
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1, overflowWrap: 'anywhere' }}>
          {item.userAgent}
        </Typography>
      ) : null}
    </Paper>
  );
}

function ImportReportsReview({ data }: { data: AdminImportReports }) {
  const { t, tPlural } = useTranslation();

  return (
    <Stack spacing={3}>
      <Box>
        <Typography variant="h5" component="h1">
          {t('admin.importReports.title')}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {t('admin.importReports.intro')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
          {tPlural('admin.importReports.count', data.count)}
        </Typography>
      </Box>

      {data.items.length === 0 ? (
        <Typography color="text.secondary">{t('admin.importReports.empty')}</Typography>
      ) : (
        <Stack spacing={2} component="ul" sx={{ listStyle: 'none', p: 0, m: 0 }}>
          {data.items.map((item) => (
            <ImportReportCard key={item.id} item={item} />
          ))}
        </Stack>
      )}
    </Stack>
  );
}

function ImportReportCard({ item }: { item: ImportReportEntry }) {
  const { t } = useTranslation();
  const formattedDate = useFormattedDate(item.createdAt);

  return (
    <Paper component="li" sx={{ p: { xs: 2, sm: 2.5 } }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', flexWrap: 'wrap', rowGap: 1 }}>
        <Chip
          size="small"
          color="primary"
          label={t(item.method === 'photo' ? 'admin.importReports.method.photo' : 'admin.importReports.method.url')}
        />
        {item.aiUsed ? <Chip size="small" variant="outlined" label={t('admin.importReports.ai')} /> : null}
        {item.errorCode ? (
          <Chip
            size="small"
            color="error"
            variant="outlined"
            label={t('admin.importReports.errorCode', { code: item.errorCode })}
          />
        ) : null}
        <Typography variant="body2" sx={{ fontWeight: 600 }}>
          {item.userEmail ?? t('admin.feedback.unknownUser')}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {formattedDate}
        </Typography>
      </Stack>

      {item.sourceUrl ? (
        <Typography variant="body2" sx={{ mt: 1, overflowWrap: 'anywhere' }}>
          <Link href={item.sourceUrl} target="_blank" rel="noopener noreferrer">
            {item.sourceUrl}
          </Link>
        </Typography>
      ) : null}

      <Typography
        sx={{ mt: 1.5, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
        color={item.comment ? 'text.primary' : 'text.secondary'}
        fontStyle={item.comment ? undefined : 'italic'}
      >
        {item.comment ?? t('admin.feedback.noComment')}
      </Typography>

      {item.draft ? (
        <Accordion disableGutters variant="outlined" sx={{ mt: 2 }}>
          <AccordionSummary expandIcon={<ExpandMoreIcon />}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {t('admin.importReports.recipeDetails', { title: item.draft.title ?? '' })}
            </Typography>
          </AccordionSummary>
          <AccordionDetails>
            <ImportedDraftDetails draft={item.draft} />
          </AccordionDetails>
        </Accordion>
      ) : (
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
          {t('admin.importReports.noDraft')}
        </Typography>
      )}
    </Paper>
  );
}

function ImportedDraftDetails({ draft }: { draft: NonNullable<ImportReportEntry['draft']> }) {
  const { t } = useTranslation();
  const [showJson, setShowJson] = useState(false);
  const ingredients = Array.isArray(draft.ingredients) ? draft.ingredients : [];
  const instructions = Array.isArray(draft.instructions) ? draft.instructions : [];
  const facts = [
    draft.prepTime ? t('admin.importReports.prepTime', { minutes: draft.prepTime }) : null,
    draft.cookTime ? t('admin.importReports.cookTime', { minutes: draft.cookTime }) : null,
    draft.servings ? t('admin.importReports.servings', { count: draft.servings }) : null,
  ].filter((fact): fact is string => fact !== null);

  return (
    <Stack spacing={2}>
      {draft.description ? <Typography variant="body2">{draft.description}</Typography> : null}
      {facts.length ? (
        <Typography variant="body2" color="text.secondary">
          {facts.join(' · ')}
        </Typography>
      ) : null}

      <Box>
        <Typography variant="subtitle2">{t('admin.importReports.ingredients')}</Typography>
        <Box component="ul" sx={{ m: 0, pl: 3 }}>
          {ingredients.map((ingredient, index) => (
            <Typography component="li" variant="body2" key={index}>
              {[ingredient.amount || null, ingredient.unit, ingredient.name].filter(Boolean).join(' ')}
            </Typography>
          ))}
        </Box>
      </Box>

      <Box>
        <Typography variant="subtitle2">{t('admin.importReports.steps')}</Typography>
        <Box component="ol" sx={{ m: 0, pl: 3 }}>
          {instructions.map((step, index) => (
            <Typography component="li" variant="body2" key={index} sx={{ whiteSpace: 'pre-wrap' }}>
              {step}
            </Typography>
          ))}
        </Box>
      </Box>

      {draft.tags?.length ? (
        <Stack direction="row" spacing={0.5} sx={{ flexWrap: 'wrap', rowGap: 0.5 }}>
          {draft.tags.map((tag) => (
            <Chip key={tag} size="small" label={tag} />
          ))}
        </Stack>
      ) : null}

      <Box>
        <Button size="small" onClick={() => setShowJson((value) => !value)}>
          {t(showJson ? 'admin.importReports.hideJson' : 'admin.importReports.showJson')}
        </Button>
        {showJson ? (
          <Box
            component="pre"
            sx={{
              mt: 1,
              p: 1.5,
              bgcolor: 'action.hover',
              borderRadius: 1,
              fontSize: 12,
              overflow: 'auto',
              maxHeight: 400,
            }}
          >
            {JSON.stringify(draft, null, 2)}
          </Box>
        ) : null}
      </Box>
    </Stack>
  );
}
