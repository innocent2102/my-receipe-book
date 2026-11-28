import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { OfflineIndicator } from '@/components/OfflineIndicator';
import { renderWithProviders, tr } from '../utils/render';

describe('OfflineIndicator', () => {
  it('renders nothing when online with no pending changes', () => {
    const { container } = renderWithProviders(<OfflineIndicator online />);
    expect(container).toBeEmptyDOMElement();
  });

  it('shows the offline badge with the generic tooltip', async () => {
    renderWithProviders(<OfflineIndicator online={false} />);
    const chip = await screen.findByLabelText(tr('offline.tooltip'));
    expect(chip).toHaveTextContent(tr('offline.label'));
  });

  it('shows the pending count while offline with queued changes', async () => {
    renderWithProviders(<OfflineIndicator online={false} pending={1} />);
    const chip = await screen.findByLabelText(tr('offline.pending.one', { count: 1 }));
    expect(chip).toHaveTextContent(tr('offline.label'));
  });

  it('shows the syncing badge when online with pending changes', async () => {
    renderWithProviders(<OfflineIndicator online pending={3} />);
    const chip = await screen.findByLabelText(tr('offline.pending.other', { count: 3 }));
    expect(chip).toHaveTextContent(tr('offline.pendingLabel'));
  });

  it('uses Polish plural forms', async () => {
    renderWithProviders(<OfflineIndicator online pending={5} />, { locale: 'pl' });
    expect(await screen.findByLabelText(tr('offline.pending.many', { count: 5 }, 'pl'))).toHaveTextContent(
      tr('offline.pendingLabel', {}, 'pl')
    );
  });
});
