import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AddToGroceryDialog, groceryCandidates } from '@/components/AddToGroceryDialog';
import { readCachedItems, readQueue } from '@/lib/groceryOffline';
import { jsonResponse, renderWithProviders, tr } from '../utils/render';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('groceryCandidates', () => {
  it('builds trimmed, named candidates with stable ids', () => {
    expect(
      groceryCandidates({
        id: 'r1',
        ingredients: [
          { name: ' Flour ', amount: 200, unit: ' g ' },
          { name: '   ' },
          { name: 'Salt' },
        ],
      })
    ).toEqual([
      { id: 'r1-0', name: 'Flour', amount: 200, unit: 'g' },
      { id: 'r1-2', name: 'Salt', amount: 0, unit: '' },
    ]);
    expect(groceryCandidates({ id: 'r2' })).toEqual([]);
  });
});

describe('AddToGroceryDialog', () => {
  const ingredients = groceryCandidates({
    id: 'r1',
    ingredients: [
      { name: 'Flour', amount: 200, unit: 'g' },
      { name: 'Eggs', amount: 2, unit: '' },
      { name: 'Salt', amount: 0, unit: '' },
    ],
  });

  function setup(fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: { id: 'l', items: [] } }))) {
    vi.stubGlobal('fetch', fetchImpl);
    const onAdded = vi.fn();
    const onClose = vi.fn();
    renderWithProviders(
      <AddToGroceryDialog open recipeId="r1" ingredients={ingredients} onClose={onClose} onAdded={onAdded} />
    );
    return { onAdded, onClose, fetchImpl, user: userEvent.setup() };
  }

  it('preselects every ingredient and shows amounts', () => {
    setup();
    const boxes = screen.getAllByRole('checkbox');
    expect(boxes).toHaveLength(3);
    boxes.forEach((box) => expect(box).toBeChecked());
    expect(screen.getByText('200 g')).toBeInTheDocument();
    expect(screen.getByText('2')).toBeInTheDocument();
  });

  it('adds only the selected ingredients and syncs them', async () => {
    const { onAdded, onClose, fetchImpl, user } = setup();
    await user.click(screen.getByText('Eggs'));
    expect(screen.getAllByRole('checkbox')[1]).not.toBeChecked();

    await user.click(screen.getByRole('button', { name: tr('common.add') }));

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(2));
    expect(onClose).toHaveBeenCalled();
    const posted = fetchImpl.mock.calls
      .filter(([, init]) => init?.method === 'POST')
      .map(([, init]) => JSON.parse(init.body).items[0]);
    expect(posted).toEqual([
      { name: 'Flour', amount: 200, unit: 'g', recipeId: 'r1' },
      { name: 'Salt', amount: 0, unit: '', recipeId: 'r1' },
    ]);
    expect(readQueue()).toEqual([]);
  });

  it('keeps additions queued locally when offline', async () => {
    const { onAdded, user } = setup(vi.fn().mockRejectedValue(new TypeError('offline')));
    await user.click(screen.getByRole('button', { name: tr('common.add') }));
    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(3));
    expect(readQueue()).toHaveLength(3);
    expect(readCachedItems().map((item) => item.name).sort()).toEqual(['Eggs', 'Flour', 'Salt']);
  });

  it('select all / clear selection toggle everything and disable adding', async () => {
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: tr('grocery.clearSelection') }));
    screen.getAllByRole('checkbox').forEach((box) => expect(box).not.toBeChecked());
    expect(screen.getByRole('button', { name: tr('common.add') })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: tr('grocery.selectAll') }));
    screen.getAllByRole('checkbox').forEach((box) => expect(box).toBeChecked());
  });

  it('cancel closes without adding', async () => {
    const { onAdded, onClose, user } = setup();
    await user.click(screen.getByRole('button', { name: tr('common.cancel') }));
    expect(onClose).toHaveBeenCalled();
    expect(onAdded).not.toHaveBeenCalled();
  });
});
