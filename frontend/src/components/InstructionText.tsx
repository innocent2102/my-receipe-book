'use client';

import { Box, Chip, Stack } from '@mui/material';
import TimerOutlinedIcon from '@mui/icons-material/TimerOutlined';
import { useTranslation } from '../i18n/LanguageProvider';
import { type RecipeTimer, formatDuration, splitInstruction } from '../lib/durations';

export function timerDurationLabel(timer: Pick<RecipeTimer, 'seconds' | 'maxSeconds'>): string {
  return timer.maxSeconds
    ? `${formatDuration(timer.seconds)} – ${formatDuration(timer.maxSeconds)}`
    : formatDuration(timer.seconds);
}

/**
 * An instruction with its durations turned into timer buttons. Timers without a phrase in
 * the text (added by hand) are listed after it. Without `onStartTimer` the text is plain.
 */
export function InstructionText({
  text,
  timers,
  onStartTimer,
  size = 'small',
}: {
  text: string;
  timers: RecipeTimer[];
  onStartTimer?: (timer: RecipeTimer) => void;
  size?: 'small' | 'medium';
}) {
  const { t } = useTranslation();
  if (!onStartTimer || timers.length === 0) return <>{text}</>;

  const { parts, loose } = splitInstruction(text, timers);
  const chip = (timer: RecipeTimer, label: string, key: string) => (
    <Chip
      key={key}
      component="button"
      type="button"
      size={size}
      color="secondary"
      variant="outlined"
      icon={<TimerOutlinedIcon />}
      label={label}
      onClick={() => onStartTimer(timer)}
      aria-label={t('timer.startAria', { duration: timer.label ? `${timer.label} (${timerDurationLabel(timer)})` : timerDurationLabel(timer) })}
      sx={{
        mx: 0.25,
        verticalAlign: 'baseline',
        height: 'auto',
        fontSize: 'inherit',
        fontWeight: 600,
        cursor: 'pointer',
        '& .MuiChip-label': { py: 0.25, whiteSpace: 'normal' },
      }}
    />
  );

  return (
    <>
      {parts.map((part, index) =>
        part.timer ? chip(part.timer, part.text, `t${index}`) : <span key={`p${index}`}>{part.text}</span>
      )}
      {loose.length > 0 ? (
        <Box component="span" sx={{ display: 'block', mt: 1 }}>
          <Stack component="span" direction="row" spacing={1} flexWrap="wrap" useFlexGap>
            {loose.map((timer, index) =>
              chip(timer, timer.label ? `${timer.label} · ${timerDurationLabel(timer)}` : timerDurationLabel(timer), `l${index}`)
            )}
          </Stack>
        </Box>
      ) : null}
    </>
  );
}
