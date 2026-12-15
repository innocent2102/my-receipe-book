import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AddToGroceryDialog, combinedGroceryCandidates, groceryCandidates } from '@/components/AddToGroceryDialog';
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

describe('combinedGroceryCandidates', () => {
  const pancakes = {
    id: 'r1',
    title: 'Pancakes',
    ingredients: [
      { name: 'Flour', amount: 200, unit: 'g' },
      { name: 'Milk', amount: 0.1, unit: 'l' },
      { name: 'Eggs', amount: 2 },
    ],
  };
  const omelette = {
    id: 'r2',
    title: 'Omelette',
    ingredients: [
      { name: ' eggs ', amount: 3 },
      { name: 'Milk', amount: 0.2, unit: 'L' },
      { name: 'Flour', amount: 1, unit: 'tbsp' },
    ],
  };

  it('adds up the same ingredient in the same unit and names every recipe it comes from', () => {
    const lines = combinedGroceryCandidates([pancakes, omelette]);

    expect(lines.map(({ name, amount, unit, recipeId, sources }) => ({ name, amount, unit, recipeId, sources }))).toEqual([
      { name: 'Flour', amount: 200, unit: 'g', recipeId: 'r1', sources: ['Pancakes'] },
      { name: 'Milk', amount: 0.3, unit: 'l', recipeId: undefined, sources: ['Pancakes', 'Omelette'] },
      { name: 'Eggs', amount: 5, unit: '', recipeId: undefined, sources: ['Pancakes', 'Omelette'] },
      { name: 'Flour', amount: 1, unit: 'tbsp', recipeId: 'r2', sources: ['Omelette'] },
    ]);
    expect(new Set(lines.map((line) => line.id)).size).toBe(lines.length);
  });

  it('counts a recipe planned twice twice but lists it once', () => {
    const [flour] = combinedGroceryCandidates([pancakes, pancakes]);
    expect(flour).toMatchObject({ amount: 400, recipeId: 'r1', sources: ['Pancakes'] });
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

  it('shows a custom title and the source recipes, and sends each line\'s own recipe', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: { id: 'l', items: [] } }));
    vi.stubGlobal('fetch', fetchImpl);
    const onAdded = vi.fn();
    renderWithProviders(
      <AddToGroceryDialog
        open
        title="Shopping for Monday"
        ingredients={combinedGroceryCandidates([
          { id: 'r1', title: 'Pancakes', ingredients: [{ name: 'Eggs', amount: 2 }, { name: 'Flour', amount: 200, unit: 'g' }] },
          { id: 'r2', title: 'Omelette', ingredients: [{ name: 'Eggs', amount: 3 }] },
        ])}
        onClose={vi.fn()}
        onAdded={onAdded}
      />
    );

    expect(screen.getByText('Shopping for Monday')).toBeInTheDocument();
    expect(screen.getByText('5 · Pancakes, Omelette')).toBeInTheDocument();
    expect(screen.getByText('200 g · Pancakes')).toBeInTheDocument();

    await userEvent.setup().click(screen.getByRole('button', { name: tr('common.add') }));

    await waitFor(() => expect(onAdded).toHaveBeenCalledWith(2));
    const posted = fetchImpl.mock.calls
      .filter(([, init]) => init?.method === 'POST')
      .map(([, init]) => JSON.parse(init.body).items[0]);
    expect(posted).toEqual([
      { name: 'Eggs', amount: 5, unit: '' },
      { name: 'Flour', amount: 200, unit: 'g', recipeId: 'r1' },
    ]);
  });
});
