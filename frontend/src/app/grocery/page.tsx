'use client';

import {
  Container,
  Typography,
  Box,
  ButtonBase,
  IconButton,
  Button,
  Paper,
  TextField,
  Autocomplete,
  CircularProgress,
  Alert,
  Stack,
} from '@mui/material';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import AddIcon from '@mui/icons-material/Add';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import CheckBoxOutlineBlankIcon from '@mui/icons-material/CheckBoxOutlineBlank';
import DeleteSweepIcon from '@mui/icons-material/DeleteSweep';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import RadioButtonUncheckedIcon from '@mui/icons-material/RadioButtonUnchecked';
import ShoppingBasketIcon from '@mui/icons-material/ShoppingBasketOutlined';
import { AppHeader } from '../../components/AppHeader';
import { OfflineIndicator } from '../../components/OfflineIndicator';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSession } from 'next-auth/react';
import { useOnline } from '../../lib/useOnline';
import { useSignInRequired } from '../../lib/useLocalUser';
import { readOffline, writeOffline } from '../../lib/offlineStore';
import {
  applyOp,
  fetchList,
  newLocalId,
  readCachedItems,
  readQueue,
  replayQueue,
  UnauthorizedError,
  writeCachedItems,
  writeQueue,
  type GroceryItem,
  type PendingOp,
} from '../../lib/groceryOffline';
import { useTranslation } from '../../i18n/LanguageProvider';
import { capitalize } from '../../lib/text';

const INGREDIENTS_CACHE_KEY = 'ingredients';
const UNITS_CACHE_KEY = 'units';

export default function GroceryPage() {
  const router = useRouter();
  const { status } = useSession();
  const { t, tPlural, locale, localeReady } = useTranslation();
  const online = useOnline();
  const signInRequired = useSignInRequired();
  const [items, setItems] = useState<GroceryItem[]>([]);
  const [queue, setQueue] = useState<PendingOp[]>([]);
  const [ingredientOptions, setIngredientOptions] = useState<string[]>([]);
  const [unitOptions, setUnitOptions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const [newAmount, setNewAmount] = useState<number | ''>('');
  const [newUnit, setNewUnit] = useState('');
  const syncing = useRef(false);

  // Offline the session endpoint may be unreachable, so never bounce the user
  // out of a list they are standing in a shop with.
  useEffect(() => {
    if (signInRequired) {
      router.replace('/login?callbackUrl=%2Fgrocery');
    }
  }, [signInRequired, router]);

  /** Show the local copy immediately — the network is only ever a refresh. */
  useEffect(() => {
    setItems(readCachedItems());
    setQueue(readQueue());
    setIngredientOptions(readOffline<string[]>(INGREDIENTS_CACHE_KEY) ?? []);
    setUnitOptions(readOffline<string[]>(UNITS_CACHE_KEY) ?? []);
    setLoading(false);
  }, []);

  const sync = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    try {
      const pending = readQueue();
      const { remaining, synced } = pending.length
        ? await replayQueue(pending)
        : { remaining: [] as PendingOp[], synced: false };

      writeQueue(remaining);
      setQueue(remaining);
      if (remaining.length > 0) return;

      // Queue is drained, so the server is now authoritative.
      const fresh = await fetchList();
      setItems(fresh);
      writeCachedItems(fresh);
      if (synced) setError(null);
    } catch (e) {
      if (e instanceof UnauthorizedError && online) {
        router.replace('/login?callbackUrl=%2Fgrocery');
        return;
      }
      // Otherwise keep working from the local copy; the queue survives a reload.
      if (online) setError(t('grocery.syncError'));
    } finally {
      syncing.current = false;
    }
  }, [online, router, t]);

  useEffect(() => {
    if (status === 'authenticated' && online) {
      void sync();
    }
  }, [status, online, sync]);

  useEffect(() => {
    if (status !== 'authenticated' || !online || !localeReady) return;

    let cancelled = false;

    /** Refreshes one suggestion list and keeps a copy for offline use. */
    const loadOptions = async (
      endpoint: string,
      cacheKey: string,
      apply: (options: string[]) => void,
      label: string
    ) => {
      try {
        const res = await fetch(`${endpoint}?locale=${encodeURIComponent(locale)}`, {
          cache: 'no-store',
        });
        const json = (await res.json().catch(() => ({}))) as {
          success?: boolean;
          data?: string[];
        };
        if (!cancelled && res.ok && json.success && Array.isArray(json.data)) {
          apply(json.data);
          writeOffline(cacheKey, json.data);
        }
      } catch (err) {
        console.error(`Error loading ${label} suggestions:`, err);
      }
    };

    void loadOptions('/api/ingredients', INGREDIENTS_CACHE_KEY, setIngredientOptions, 'ingredient');
    void loadOptions('/api/units', UNITS_CACHE_KEY, setUnitOptions, 'unit');

    return () => {
      cancelled = true;
    };
  }, [status, online, locale, localeReady]);

  /** Single write path: update the local copy, queue the changes, then sync. */
  const enqueue = useCallback(
    (...ops: PendingOp[]) => {
      if (ops.length === 0) return;

      setItems((prev) => {
        const next = ops.reduce(applyOp, prev);
        writeCachedItems(next);
        return next;
      });
      setQueue((prev) => {
        const next = [...prev, ...ops];
        writeQueue(next);
        return next;
      });
      if (online) {
        // Let state settle first so sync reads the queue including these ops.
        setTimeout(() => void sync(), 0);
      }
    },
    [online, sync]
  );

  const handleToggle = (item: GroceryItem) =>
    enqueue({ kind: 'toggle', itemId: item.id, checked: !item.checked });

  const handleRemove = (item: GroceryItem) => enqueue({ kind: 'remove', itemId: item.id });

  const handleClearChecked = () => enqueue({ kind: 'clearChecked' });

  /** Ticks everything off (or puts it all back), one operation per item. */
  const handleToggleAll = (checked: boolean) =>
    enqueue(
      ...items
        .filter((item) => item.checked !== checked)
        .map((item): PendingOp => ({ kind: 'toggle', itemId: item.id, checked }))
    );

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) return;

    enqueue({
      kind: 'add',
      localId: newLocalId(),
      name,
      amount: newAmount === '' ? 0 : Number(newAmount),
      unit: newUnit.trim(),
    });

    setNewName('');
    setNewAmount('');
    setNewUnit('');
    // Back to the name field so the next item can be typed straight away.
    nameInputRef.current?.focus();
  };

  if (signInRequired) {
    return null;
  }

  const checkedCount = items.filter((item) => item.checked).length;
  const allChecked = items.length > 0 && checkedCount === items.length;

  return (
    <>
      <AppHeader
        title={t('grocery.title')}
        status={<OfflineIndicator online={online} pending={queue.length} />}
      />

      <Container maxWidth="sm" sx={{ mt: { xs: 2, sm: 3 }, mb: 4 }}>
        {error && (
          <Alert severity="error" sx={{ mb: 3 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        <Paper sx={{ p: { xs: 1.5, sm: 2 }, mb: 3 }}>
          <Box
            component="form"
            onSubmit={handleAdd}
            sx={{ display: 'flex', gap: 1, flexWrap: { xs: 'wrap', sm: 'nowrap' } }}
          >
            <Autocomplete
              freeSolo
              autoHighlight
              selectOnFocus
              handleHomeEndKeys
              options={ingredientOptions}
              inputValue={newName}
              value={newName}
              sx={{ flex: { xs: '1 1 100%', sm: 2 } }}
              onInputChange={(_event, value) => setNewName(value)}
              onChange={(_event, value) => setNewName(typeof value === 'string' ? value : '')}
              renderInput={(params) => (
                <TextField {...params} inputRef={nameInputRef} size="small" label={t('grocery.itemName')} />
              )}
            />
            <TextField
              size="small"
              type="number"
              label={t('add.amount')}
              value={newAmount}
              onChange={(e) => setNewAmount(e.target.value ? Number(e.target.value) : '')}
              sx={{ flex: { xs: 1, sm: '0 0 90px' } }}
              inputProps={{ step: 0.1 }}
            />
            <Autocomplete
              freeSolo
              autoHighlight
              selectOnFocus
              handleHomeEndKeys
              options={unitOptions}
              inputValue={newUnit}
              value={newUnit}
              sx={{ flex: { xs: 1, sm: '0 0 110px' } }}
              onInputChange={(_event, value) => setNewUnit(value)}
              onChange={(_event, value) => setNewUnit(typeof value === 'string' ? value : '')}
              renderInput={(params) => <TextField {...params} size="small" label={t('add.unit')} />}
            />
            <IconButton
              type="submit"
              aria-label={t('common.add')}
              disabled={!newName.trim()}
              sx={{
                width: 40,
                height: 40,
                borderRadius: 2,
                bgcolor: 'primary.main',
                color: 'primary.contrastText',
                '&:hover': { bgcolor: 'primary.dark' },
                '&.Mui-disabled': { bgcolor: 'action.disabledBackground' },
              }}
            >
              <AddIcon />
            </IconButton>
          </Box>
        </Paper>

        {loading ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
            <CircularProgress />
          </Box>
        ) : items.length === 0 ? (
          <Paper sx={{ p: 4, textAlign: 'center' }}>
            <ShoppingBasketIcon sx={{ fontSize: 48, color: 'primary.main', mb: 1 }} />
            <Typography variant="body1" color="text.secondary">
              {t('grocery.empty')}
            </Typography>
          </Paper>
        ) : (
          <>
            <Stack
              direction="row"
              sx={{ mb: 1.5, alignItems: 'center', justifyContent: 'space-between', gap: 1 }}
            >
              <Box>
                <Typography variant="subtitle2">
                  {tPlural('grocery.count', items.length, { count: items.length })}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  {t('grocery.tapHint')}
                </Typography>
              </Box>
              <Stack direction="row" spacing={0.5}>
                <Button
                  size="small"
                  startIcon={allChecked ? <CheckBoxOutlineBlankIcon /> : <DoneAllIcon />}
                  onClick={() => handleToggleAll(!allChecked)}
                >
                  {allChecked ? t('grocery.unmarkAll') : t('grocery.markAll')}
                </Button>
                <Button
                  size="small"
                  color="error"
                  startIcon={<DeleteSweepIcon />}
                  onClick={handleClearChecked}
                  disabled={checkedCount === 0}
                >
                  {t('grocery.clearChecked')}
                </Button>
              </Stack>
            </Stack>

            {[
              { key: 'toBuy', label: t('grocery.toBuy'), list: items.filter((i) => !i.checked) },
              { key: 'bought', label: t('grocery.bought'), list: items.filter((i) => i.checked) },
            ]
              .filter((section) => section.list.length > 0)
              .map((section) => (
                <Box key={section.key} sx={{ mb: 3 }}>
                  <Typography
                    variant="overline"
                    color="text.secondary"
                    sx={{ display: 'block', mb: 1, fontWeight: 700, letterSpacing: 1.2 }}
                  >
                    {section.label} · {section.list.length}
                  </Typography>
                  <Stack spacing={1}>
                    {section.list.map((item) => {
                      const amount = [item.amount || '', item.unit]
                        .map((part) => String(part).trim())
                        .filter((part) => part !== '')
                        .join(' ');
                      return (
                        <Paper
                          key={item.id}
                          sx={{
                            display: 'flex',
                            alignItems: 'center',
                            borderRadius: 3,
                            overflow: 'hidden',
                            opacity: item.checked ? 0.6 : 1,
                            transition: 'opacity 0.2s',
                          }}
                        >
                          <ButtonBase
                            onClick={() => handleToggle(item)}
                            role="checkbox"
                            aria-checked={item.checked}
                            sx={{
                              flex: 1,
                              minWidth: 0,
                              justifyContent: 'flex-start',
                              textAlign: 'left',
                              gap: 1.5,
                              py: 1.25,
                              pl: 1.5,
                              pr: 1,
                            }}
                          >
                            {item.checked ? (
                              <CheckCircleIcon color="secondary" />
                            ) : (
                              <RadioButtonUncheckedIcon sx={{ color: 'text.disabled' }} />
                            )}
                            <Typography
                              sx={{
                                flex: 1,
                                minWidth: 0,
                                fontWeight: 500,
                                textDecoration: item.checked ? 'line-through' : 'none',
                                overflowWrap: 'anywhere',
                              }}
                            >
                              {capitalize(item.name)}
                            </Typography>
                            {amount ? (
                              <Typography
                                variant="body2"
                                sx={{ color: 'warning.main', fontWeight: 600, whiteSpace: 'nowrap' }}
                              >
                                {amount}
                              </Typography>
                            ) : null}
                          </ButtonBase>
                          <IconButton
                            aria-label={t('grocery.removeAria', { name: item.name })}
                            onClick={() => handleRemove(item)}
                            sx={{ mr: 0.5, color: 'text.secondary', '&:hover': { color: 'error.main' } }}
                          >
                            <DeleteOutlineIcon />
                          </IconButton>
                        </Paper>
                      );
                    })}
                  </Stack>
                </Box>
              ))}
          </>
        )}
      </Container>
    </>
  );
}
