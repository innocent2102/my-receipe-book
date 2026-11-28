import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlanRecipeDialog } from '@/components/PlanRecipeDialog';
import { jsonResponse, renderWithProviders, tr } from '../utils/render';

afterEach(() => {
  vi.unstubAllGlobals();
});

const choices = [
  { id: 'r1', title: 'Pancakes' },
  { id: 'r2', title: 'Salad' },
];

function setup(props: Partial<Parameters<typeof PlanRecipeDialog>[0]> = {}, response = jsonResponse({ success: true })) {
  const fetchMock = vi.fn().mockResolvedValue(response);
  vi.stubGlobal('fetch', fetchMock);
  const onClose = vi.fn();
  const onPlanned = vi.fn();
  renderWithProviders(
    <PlanRecipeDialog open defaultDate="2024-05-06" onClose={onClose} onPlanned={onPlanned} {...props} />
  );
  return { fetchMock, onClose, onPlanned, user: userEvent.setup() };
}

const submit = () => screen.getByRole('button', { name: tr('planner.addToPlan') });

describe('PlanRecipeDialog', () => {
  it('plans a fixed recipe on the default date', async () => {
    const { fetchMock, onClose, onPlanned, user } = setup({ recipe: choices[0] });
    expect(screen.getByText('Pancakes')).toBeInTheDocument();
    expect(screen.getByLabelText(tr('planner.dateLabel'))).toHaveValue('2024-05-06');

    await user.click(submit());

    await waitFor(() => expect(onPlanned).toHaveBeenCalledWith('Pancakes'));
    expect(onClose).toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledWith('/api/meal-plans', expect.objectContaining({ method: 'POST' }));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ recipeId: 'r1', date: '2024-05-06' });
  });

  it('sends the chosen time and date', async () => {
    const { fetchMock, user } = setup({ recipe: choices[0] });
    const date = screen.getByLabelText(tr('planner.dateLabel'));
    await user.clear(date);
    await user.type(date, '2024-05-08');
    await user.type(screen.getByLabelText(tr('planner.timeLabel')), '18:30');
    await user.click(submit());
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      recipeId: 'r1',
      date: '2024-05-08',
      time: '18:30',
    });
  });

  it('requires picking a recipe when none is fixed', async () => {
    const { fetchMock, onPlanned, user } = setup({ choices });
    expect(submit()).toBeDisabled();

    await user.click(screen.getByLabelText(tr('planner.recipeLabel')));
    await user.click(await screen.findByRole('option', { name: 'Salad' }));
    expect(submit()).toBeEnabled();

    await user.click(submit());
    await waitFor(() => expect(onPlanned).toHaveBeenCalledWith('Salad'));
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).recipeId).toBe('r2');
  });

  it('shows the server error and stays open', async () => {
    const { onClose, user } = setup({ recipe: choices[0] }, jsonResponse({ success: false, error: 'Date in the past' }, 400));
    await user.click(submit());
    expect(await screen.findByText('Date in the past')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('falls back to a generic message when the request fails', async () => {
    const { user } = setup({ recipe: choices[0] }, new Response('oops', { status: 500 }));
    await user.click(submit());
    expect(await screen.findByText(tr('planner.saveError'))).toBeInTheDocument();
  });
});
