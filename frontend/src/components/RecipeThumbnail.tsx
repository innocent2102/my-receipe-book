'use client';

import { Box } from '@mui/material';
import { alpha } from '@mui/material/styles';
import RestaurantIcon from '@mui/icons-material/Restaurant';
import { recipeCoverUrl } from '../lib/recipeImage';

interface RecipeThumbnailProps {
  imageUrl?: string;
  /** A YouTube link whose thumbnail stands in when there is no photo. */
  videoUrl?: string;
  alt: string;
  /** Square edge length in pixels, or a responsive sx width/height value. */
  size?: number | string;
  rounded?: number;
}

/** Recipe photo with a neutral placeholder, so lists keep an even rhythm without one. */
export function RecipeThumbnail({ imageUrl, videoUrl, alt, size = 56, rounded = 1 }: RecipeThumbnailProps) {
  const coverUrl = recipeCoverUrl({ imageUrl, videoUrl });
  const sx = {
    width: size,
    height: size,
    flexShrink: 0,
    borderRadius: rounded,
    overflow: 'hidden',
  } as const;

  if (!coverUrl) {
    return (
      <Box
        sx={{
          ...sx,
          bgcolor: (theme) => alpha(theme.palette.primary.main, 0.1),
          color: 'primary.main',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <RestaurantIcon fontSize="small" />
      </Box>
    );
  }

  return (
    // A plain <img>: photos can come from any imported site, which next/image would
    // need configured per domain.
    <Box component="img" src={coverUrl} alt={alt} loading="lazy" sx={{ ...sx, objectFit: 'cover' }} />
  );
}
