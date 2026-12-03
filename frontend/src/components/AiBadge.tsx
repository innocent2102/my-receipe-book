'use client';

import { Chip } from '@mui/material';
import AutoAwesomeIcon from '@mui/icons-material/AutoAwesome';
import { useTranslation } from '../i18n/LanguageProvider';

/** Marks an action that uses AI (and may become a paid feature). */
export function AiBadge() {
  const { t } = useTranslation();
  return (
    <Chip
      component="span"
      size="small"
      color="secondary"
      variant="outlined"
      icon={<AutoAwesomeIcon />}
      label={t('ai.badge')}
      title={t('ai.badgeHint')}
      // Decorative next to the action's own label, so its accessible name stays unchanged.
      aria-hidden
      sx={{ height: 20, ml: 1, fontSize: 11, fontWeight: 700, '& .MuiChip-icon': { fontSize: 14 } }}
    />
  );
}
