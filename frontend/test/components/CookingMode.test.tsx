import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RecipeDetailPage from '@/app/recipes/[id]/page';
import { TimerHost } from '@/components/TimerHost';
import { loadCookingSession, saveCookingSession, newCookingSession } from '@/lib/cookingSession';
import { getTimerState, resetTimerStore } from '@/lib/kitchenTimers';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
import { navigation, signedIn } from '../utils/nextMocks';

const recipe = {
  id: 'r1',
  title: 'Soup',
  servings: 2,
  ingredients: [
    { id: 'i1', name: 'Onion', amount: 1, unit: 'pcs' },
    { id: 'i2', name: 'Salt', amount: 0, unit: '' },
  ],
  instructions: ['Chop the onion.', 'Boil the water for 20 minutes.', 'Serve.'],
};

function setup(data: Record<string, unknown> = recipe) {
  signedIn();
  navigation.params = { id: 'r1' };
  const fetchMock = stubFetch((url, init) => {
    if (init.method === 'PUT') {
      return jsonResponse({ success: true, data: { ...data, ...(JSON.parse(String(init.body)) as object), id: 'r1' } });
    }
    return jsonResponse({ success: true, data });
  });
  renderWithProviders(
    <>
      <RecipeDetailPage />
      <TimerHost />
    </>
  );
  return { fetchMock, user: userEvent.setup() };
}

const cookingDialog = () => screen.getByRole('dialog', { name: 'Soup' });
const stepLabel = (step: number) => tr('cooking.stepOf', { step, total: 3 });

async function startCooking(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole('button', { name: tr('cooking.startAction') }));
  await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: tr('cooking.start') }));
  return cookingDialog();
}

beforeEach(() => {
  resetTimerStore();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  resetTimerStore();
});

describe('cooking mode', () => {
  it('scales ingredients and walks through the steps one at a time', async () => {
    const { user } = setup();
    await user.click(await screen.findByRole('button', { name: tr('cooking.startAction') }));
    const start = screen.getByRole('dialog');
    await user.click(within(start).getByRole('button', { name: tr('detail.increaseServings') }));
    await user.click(within(start).getByRole('button', { name: tr('detail.increaseServings') }));
    await user.click(within(start).getByRole('button', { name: tr('cooking.start') }));

    const dialog = cookingDialog();
    expect(within(dialog).getByText(stepLabel(1))).toBeInTheDocument();
    expect(within(dialog).getByText('Chop the onion.')).toBeInTheDocument();
    // The step's ingredients, for 4 servings instead of 2.
    const onion = within(dialog).getByRole('checkbox', { name: tr('cooking.ingredientAria', { name: 'Onion' }) });
    expect(onion).toHaveTextContent('2');
    await user.click(onion);
    expect(onion).toHaveAttribute('aria-checked', 'true');

    expect(within(dialog).getByRole('button', { name: tr('cooking.previous') })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: tr('cooking.next') }));
    expect(within(dialog).getByText(stepLabel(2))).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: tr('cooking.markDone') }));
    expect(within(dialog).getByText(tr('cooking.doneCount', { done: 1, total: 3 }))).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: tr('cooking.goToStep', { number: 3 }) }));
    expect(within(dialog).getByText('Serve.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: tr('cooking.finish') })).toBeInTheDocument();

    await user.keyboard('{ArrowLeft}');
    expect(within(dialog).getByText(stepLabel(2))).toBeInTheDocument();

    // The full list opens without leaving cooking mode and keeps the ticks.
    await user.click(within(dialog).getByRole('button', { name: tr('cooking.ingredients') }));
    const salt = await screen.findByRole('checkbox', { name: tr('cooking.ingredientAria', { name: 'Salt' }) });
    expect(screen.getAllByRole('checkbox', { name: tr('cooking.ingredientAria', { name: 'Onion' }) })[0]).toHaveAttribute(
      'aria-checked',
      'true'
    );
    expect(salt).toHaveAttribute('aria-checked', 'false');

    await waitFor(async () =>
      expect(await loadCookingSession('u1', 'r1')).toMatchObject({ servings: 4, step: 1, done: [1], prepared: [0] })
    );
  });

  it('lets the user leave and resume, or start over', async () => {
    await saveCookingSession('u1', { ...newCookingSession('r1', 2), step: 2, done: [0, 1] });
    const { user } = setup();
    await screen.findByText('Serve.');
    await user.click(await screen.findByRole('button', { name: tr('cooking.continueAction') }));
    expect(screen.getByText(tr('cooking.resumeText', { step: 3, total: 3 }))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: tr('cooking.resume') }));
    expect(within(cookingDialog()).getByText(stepLabel(3))).toBeInTheDocument();

    await user.click(within(cookingDialog()).getByRole('button', { name: tr('cooking.leave') }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Soup' })).toBeNull());

    await user.click(await screen.findByRole('button', { name: tr('cooking.continueAction') }));
    await user.click(screen.getByRole('button', { name: tr('cooking.restart') }));
    const dialog = cookingDialog();
    expect(within(dialog).getByText(stepLabel(1))).toBeInTheDocument();
    expect(within(dialog).getByText(tr('cooking.doneCount', { done: 0, total: 3 }))).toBeInTheDocument();
  });

  it('keeps the screen on while cooking and lets it sleep afterwards', async () => {
    const release = vi.fn(async () => {});
    const request = vi.fn(async () => ({ released: false, release, addEventListener: vi.fn() }));
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    try {
      const { user } = setup();
      await startCooking(user);
      await waitFor(() => expect(request).toHaveBeenCalledWith('screen'));

      await user.click(within(cookingDialog()).getByRole('button', { name: tr('cooking.leave') }));
      await waitFor(() => expect(release).toHaveBeenCalled());
    } finally {
      Reflect.deleteProperty(navigator, 'wakeLock');
    }
  });

  it('follows voice commands when voice navigation is on', async () => {
    let recognition: { onresult: ((event: unknown) => void) | null; lang: string; start: () => void } | null = null;
    class FakeRecognition {
      lang = '';
      continuous = false;
      interimResults = false;
      onresult: ((event: unknown) => void) | null = null;
      onerror = null;
      onend = null;
      start = vi.fn();
      stop = vi.fn();
      abort = vi.fn();
      constructor() {
        recognition = this;
      }
    }
    vi.stubGlobal('SpeechRecognition', FakeRecognition);
    const { user } = setup();
    const dialog = await startCooking(user);

    await user.click(within(dialog).getByRole('button', { name: tr('cooking.voiceOn') }));
    expect(recognition!.lang).toBe('en-US');
    expect(recognition!.start).toHaveBeenCalled();

    const say = (transcript: string) =>
      act(() => {
        const result = Object.assign([{ transcript }], { isFinal: true });
        recognition!.onresult!({ resultIndex: 0, results: [result] });
      });
    say('next step');
    expect(within(dialog).getByText(stepLabel(2))).toBeInTheDocument();
    say('previous');
    expect(within(dialog).getByText(stepLabel(1))).toBeInTheDocument();
    say('show ingredients');
    expect(await screen.findByRole('checkbox', { name: tr('cooking.ingredientAria', { name: 'Salt' }) })).toBeInTheDocument();
  });

  it('hides voice navigation where the browser cannot listen', async () => {
    const { user } = setup();
    const dialog = await startCooking(user);
    expect(within(dialog).queryByRole('button', { name: tr('cooking.voiceOn') })).toBeNull();
    expect(within(dialog).getByRole('button', { name: tr('cooking.next') })).toBeEnabled();
  });

  it('starts a timer from a step and confirms cancelling it before finishing', async () => {
    const { user, fetchMock } = setup();
    const dialog = await startCooking(user);
    await user.click(within(dialog).getByRole('button', { name: tr('cooking.next') }));

    await user.click(within(dialog).getByRole('button', { name: tr('timer.startAria', { duration: '20 min' }) }));
    const timerDialog = screen.getByRole('dialog', { name: tr('timer.startTitle') });
    expect(within(timerDialog).getByRole('spinbutton', { name: `${tr('timer.duration')}: ${tr('timer.minutes')}` })).toHaveValue(20);
    await user.click(within(timerDialog).getByRole('button', { name: tr('timer.start') }));

    expect(getTimerState().timers).toEqual([
      expect.objectContaining({ label: 'Boil the water for 20 minutes.', durationMs: 1_200_000, recipeId: 'r1', step: 1, status: 'running' }),
    ]);
    expect(await within(dialog).findByRole('group', { name: 'Boil the water for 20 minutes.' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: tr('cooking.next') }));
    // Timers stay visible on later steps.
    expect(within(dialog).getByRole('group', { name: 'Boil the water for 20 minutes.' })).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: tr('cooking.finish') }));
    await user.click(await screen.findByRole('button', { name: tr('cooking.cancelTimersAndFinish') }));
    expect(getTimerState().timers).toEqual([]);

    const finish = await screen.findByRole('dialog', { name: tr('cooking.finishTitle') });
    // MUI Rating reads the pointer position, which jsdom has no layout for.
    fireEvent.click(within(finish).getByRole('radio', { name: '4 Stars' }));
    await user.type(within(finish).getByRole('textbox', { name: tr('cooking.note') }), 'Less salt');
    await user.click(within(finish).getByRole('button', { name: tr('cooking.saveAndFinish') }));

    expect(await screen.findByText(tr('cooking.finished'))).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Soup' })).toBeNull();
    expect(fetchCalls(fetchMock, 'PUT', '/api/recipes')[0].body).toMatchObject({
      title: 'Soup',
      rating: 4,
      notes: `${new Date().toLocaleDateString('en')}: Less salt`,
    });
    expect(await loadCookingSession('u1', 'r1')).toBeNull();
    expect(screen.getByRole('button', { name: tr('cooking.startAction') })).toBeInTheDocument();
  });

  it('finishes without saving anything when the user skips the wrap-up', async () => {
    const { user, fetchMock } = setup();
    const dialog = await startCooking(user);
    await user.click(within(dialog).getByRole('button', { name: tr('cooking.goToStep', { number: 3 }) }));
    await user.click(within(dialog).getByRole('button', { name: tr('cooking.finish') }));
    await user.click(await screen.findByRole('button', { name: tr('cooking.skip') }));

    expect(await screen.findByText(tr('cooking.finished'))).toBeInTheDocument();
    expect(fetchCalls(fetchMock, 'PUT', '/api/recipes')).toEqual([]);
  });

  it('is not offered for recipes without steps', async () => {
    setup({ ...recipe, instructions: [] });
    expect(await screen.findByRole('button', { name: tr('cooking.startAction') })).toBeDisabled();
  });
});

describe('recipe details', () => {
  it('shows saved timers on the steps and the owner rating and notes', async () => {
    const { user } = setup({
      ...recipe,
      timers: [{ step: 2, seconds: 60, label: 'Rest' }],
      rating: 5,
      notes: 'Great with bread',
    });

    expect(await screen.findByText('Great with bread')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: tr('detail.ratingAria', { rating: 5 }) })).toBeInTheDocument();
    // The detected "20 minutes" is not shown: saved timers replace detection.
    expect(screen.queryByRole('button', { name: tr('timer.startAria', { duration: '20 min' }) })).toBeNull();

    await user.click(screen.getByRole('button', { name: tr('timer.startAria', { duration: 'Rest (1 min)' }) }));
    await user.click(screen.getByRole('button', { name: tr('timer.start') }));
    expect(getTimerState().timers).toEqual([expect.objectContaining({ label: 'Rest', durationMs: 60_000, recipeTitle: 'Soup' })]);
  });
});
