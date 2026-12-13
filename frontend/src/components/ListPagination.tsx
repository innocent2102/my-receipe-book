'use client';

import { useId } from 'react';
import { MenuItem, Pagination, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from '../i18n/LanguageProvider';
import { PAGE_SIZE_OPTIONS } from '../lib/pageSize';

type ListPaginationProps = {
  /** 1-based current page. */
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
};

/** Page numbers, a "1–12 of 40" range and a per-page picker for a list of recipes. */
export function ListPagination({ page, pageSize, total, onPageChange, onPageSizeChange }: ListPaginationProps) {
  const { t } = useTranslation();
  const sizeLabelId = useId();
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <Stack
      component="nav"
      aria-label={t('recipes.pagination.label')}
      direction={{ xs: 'column', sm: 'row' }}
      alignItems="center"
      justifyContent="space-between"
      spacing={2}
      sx={{ mt: 3 }}
    >
      <Stack direction="row" alignItems="center" spacing={1.5}>
        <Typography id={sizeLabelId} variant="body2" color="text.secondary">
          {t('recipes.pagination.perPage')}
        </Typography>
        <TextField
          select
          size="small"
          value={pageSize}
          onChange={(event) => onPageSizeChange(Number(event.target.value))}
          SelectProps={{ SelectDisplayProps: { 'aria-labelledby': sizeLabelId } as object }}
          sx={{ minWidth: 80 }}
        >
          {PAGE_SIZE_OPTIONS.map((size) => (
            <MenuItem key={size} value={size}>
              {size}
            </MenuItem>
          ))}
        </TextField>
        <Typography variant="body2" color="text.secondary" aria-live="polite">
          {t('recipes.pagination.range', { from, to, total })}
        </Typography>
      </Stack>
      {pageCount > 1 ? (
        <Pagination
          page={page}
          count={pageCount}
          onChange={(_, next) => onPageChange(next)}
          color="primary"
          shape="rounded"
          showFirstButton
          showLastButton
          siblingCount={1}
          getItemAriaLabel={(type, itemPage, selected) => {
            if (type === 'page') {
              return selected
                ? t('recipes.pagination.current', { page: itemPage ?? '' })
                : t('recipes.pagination.page', { page: itemPage ?? '' });
            }
            if (type === 'first' || type === 'last' || type === 'next' || type === 'previous') {
              return t(`recipes.pagination.${type}`);
            }
            return '';
          }}
        />
      ) : null}
    </Stack>
  );
}
