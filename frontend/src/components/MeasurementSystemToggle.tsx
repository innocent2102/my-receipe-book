'use client';

import { ToggleButton, ToggleButtonGroup } from '@mui/material';
import { useTranslation } from '../i18n/LanguageProvider';
import { DISPLAY_SYSTEMS, type DisplaySystem } from '../lib/measurement';
import { useDisplaySystem } from '../lib/measurementPreference';

const LABEL_KEYS = {
  original: 'units.system.original',
  metric: 'units.system.metric',
  us: 'units.system.us',
} as const satisfies Record<DisplaySystem, string>;

/** Compact pill segments, as used next to the ingredients heading. */
const pillGroupSx = {
  gap: 0.5,
  '& .MuiToggleButtonGroup-grouped': {
    border: 0,
    m: 0,
    borderRadius: 999,
    '&:not(:first-of-type)': { borderRadius: 999, ml: 0, borderLeft: 0 },
    '&:not(:last-of-type)': { borderRadius: 999 },
  },
} as const;

const pillButtonSx = {
  px: 1.5,
  py: 0.5,
  textTransform: 'none',
  fontWeight: 600,
  lineHeight: 1.6,
  color: 'text.secondary',
  '&.Mui-selected, &.Mui-selected:hover': {
    bgcolor: 'action.selected',
    color: 'text.primary',
    fontWeight: 700,
  },
} as const;

/**
 * Metric / US / Original switch for ingredient amounts. `fullWidth` renders the regular
 * segmented control used on the settings page; otherwise it is a compact pill switch.
 */
export function MeasurementSystemToggle({ fullWidth = false }: { fullWidth?: boolean }) {
  const { t } = useTranslation();
  const [system, setSystem] = useDisplaySystem();

  return (
    <ToggleButtonGroup
      exclusive
      size={fullWidth ? 'medium' : 'small'}
      fullWidth={fullWidth}
      color="primary"
      value={system}
      onChange={(_event, value: DisplaySystem | null) => {
        if (value) setSystem(value);
      }}
      aria-label={t('units.system.label')}
      sx={fullWidth ? undefined : pillGroupSx}
    >
      {DISPLAY_SYSTEMS.map((item) => (
        <ToggleButton key={item} value={item} sx={fullWidth ? undefined : pillButtonSx}>
          {t(LABEL_KEYS[item])}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
}
