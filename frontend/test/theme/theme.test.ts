import { describe, expect, it } from 'vitest';
import { darkTheme, lightTheme } from '@/theme/theme';

const variants = [
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'subtitle1',
  'subtitle2',
  'body1',
  'body2',
  'button',
  'caption',
  'overline',
] as const;

describe('theme typography', () => {
  it.each([
    ['light', lightTheme],
    ['dark', darkTheme],
  ])('uses the single app font for every text style in the %s theme', (_mode, theme) => {
    const { fontFamily } = theme.typography;
    expect(fontFamily).toMatch(/^var\(--font-app\), "Plus Jakarta Sans"/);
    for (const variant of variants) {
      expect(theme.typography[variant].fontFamily, variant).toBe(fontFamily);
    }
  });
});
