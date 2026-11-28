import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import FeaturesPage from '@/app/features/page';
import { featureSections } from '@/app/features/content';
import { renderWithProviders, tr } from '../utils/render';
import { router } from '../utils/nextMocks';

describe('FeaturesPage', () => {
  it.each(['en', 'pl'] as const)('lists every section and item in %s', async (locale) => {
    renderWithProviders(<FeaturesPage />, { locale });
    const sections = featureSections[locale];
    expect(await screen.findByRole('heading', { level: 2, name: sections[0].title })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(sections.length);
    for (const section of sections) {
      for (const item of section.items) expect(screen.getAllByText(item).length).toBeGreaterThan(0);
    }
  });

  it('goes back to the recipes', async () => {
    renderWithProviders(<FeaturesPage />);
    await userEvent.click(screen.getByRole('button', { name: tr('features.backAria') }));
    expect(router.push).toHaveBeenCalledWith('/recipes');
  });
});
