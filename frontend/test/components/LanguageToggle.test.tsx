import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { LanguageToggle } from '@/components/LanguageToggle';
import { localeNames } from '@/i18n/translations';
import { renderWithProviders, tr } from '../utils/render';

describe('LanguageToggle', () => {
  it('marks the current locale and switches to the chosen one', async () => {
    const user = userEvent.setup();
    renderWithProviders(<LanguageToggle />);

    const button = await screen.findByRole('button', { name: tr('language.label') });
    await user.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByRole('menuitem', { name: localeNames.en })).toHaveClass('Mui-selected');

    await user.click(screen.getByRole('menuitem', { name: localeNames.pl }));

    expect(await screen.findByRole('button', { name: tr('language.label', {}, 'pl') })).toBeInTheDocument();
    expect(window.localStorage.getItem('recipe-book.locale')).toBe('pl');
    await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
  });
});
