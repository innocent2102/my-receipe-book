import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { TimerHost } from '@/components/TimerHost';
import { getTimerState, resetTimerStore, startTimer, tickTimers } from '@/lib/kitchenTimers';
import { readLocal, writeLocal } from '@/lib/localDb';
import { renderWithProviders, tr } from '../utils/render';
import { signedIn } from '../utils/nextMocks';

const savedTimer = (overrides: Record<string, unknown>) => ({
  id: 't1',
  label: 'Bake the cake',
  recipeTitle: 'Cake',
  durationMs: 600_000,
  remainingMs: 600_000,
  status: 'running',
  ...overrides,
});

beforeEach(() => {
  resetTimerStore();
  signedIn();
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetTimerStore();
});

describe('TimerHost', () => {
  it('shows timers that ran out while the app was closed and lets the user extend or dismiss them', async () => {
    await writeLocal('u1', 'kitchenTimers', [savedTimer({ endsAt: Date.now() - 5_000 })]);
    const user = userEvent.setup();
    renderWithProviders(<TimerHost />);

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(tr('timer.finished'));
    expect(alert).toHaveTextContent('Bake the cake · Cake');

    await user.click(within(alert).getByRole('button', { name: '+1 min' }));
    expect(screen.queryByRole('alert')).toBeNull();
    expect(getTimerState().timers[0]).toMatchObject({ status: 'running', remainingMs: 60_000 });

    act(() => {
      tickTimers(Date.now() + 61_000);
    });
    await user.click(within(await screen.findByRole('alert')).getByRole('button', { name: tr('timer.dismiss') }));
    expect(getTimerState().timers).toEqual([]);
    await waitFor(async () => expect(await readLocal('u1', 'kitchenTimers')).toEqual([]));
  });

  it('keeps a running timer counting from its end time after a reload', async () => {
    await writeLocal('u1', 'kitchenTimers', [savedTimer({ endsAt: Date.now() + 90_000 })]);
    const user = userEvent.setup();
    renderWithProviders(<TimerHost />);

    await user.click(await screen.findByRole('button', { name: tr('timer.openPanel', { count: 1 }) }));
    const row = await screen.findByRole('group', { name: 'Bake the cake' });
    expect(row).toHaveTextContent(/1:(29|30)/);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('raises the alarm with a device notification when a timer ends', async () => {
    const notification = vi.fn();
    vi.stubGlobal('Notification', Object.assign(notification, { permission: 'granted', requestPermission: vi.fn() }));
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    try {
      renderWithProviders(<TimerHost />);
      act(() => {
        startTimer({ label: 'Rest the dough', recipeTitle: 'Bread', durationMs: 30_000 });
      });
      act(() => {
        tickTimers(Date.now() + 31_000);
      });

      expect(await screen.findByRole('alert')).toHaveTextContent('Rest the dough · Bread');
      expect(vibrate).toHaveBeenCalled();
      expect(notification).toHaveBeenCalledWith(
        tr('timer.finished'),
        expect.objectContaining({ body: 'Rest the dough · Bread' })
      );
    } finally {
      Reflect.deleteProperty(navigator, 'vibrate');
    }
  });

  it('runs several timers at once and creates custom ones from the panel', async () => {
    const user = userEvent.setup();
    renderWithProviders(<TimerHost />);
    act(() => {
      startTimer({ label: 'Pasta', durationMs: 600_000 });
    });

    await user.click(await screen.findByRole('button', { name: tr('timer.openPanel', { count: 1 }) }));
    const panel = await screen.findByRole('presentation');
    await user.type(within(panel).getByRole('textbox', { name: tr('timer.label') }), 'Eggs');
    await user.type(within(panel).getByRole('spinbutton', { name: `${tr('timer.duration')}: ${tr('timer.minutes')}` }), '7');
    await user.click(within(panel).getByRole('button', { name: tr('timer.start') }));

    expect(getTimerState().timers.map((timer) => [timer.label, timer.status, timer.durationMs])).toEqual([
      ['Pasta', 'running', 600_000],
      ['Eggs', 'running', 420_000],
    ]);

    const pasta = within(panel).getByRole('group', { name: 'Pasta' });
    await user.click(within(pasta).getByRole('button', { name: tr('timer.pause') }));
    expect(getTimerState().timers[0].status).toBe('paused');
    expect(getTimerState().timers[1].status).toBe('running');
    await user.click(within(pasta).getByRole('button', { name: tr('timer.minusMinute') }));
    expect(getTimerState().timers[0].remainingMs).toBeLessThanOrEqual(540_000);
    await user.click(within(pasta).getByRole('button', { name: tr('timer.cancel') }));
    expect(getTimerState().timers.map((timer) => timer.label)).toEqual(['Eggs']);

    await waitFor(async () =>
      expect(await readLocal('u1', 'kitchenTimers')).toEqual([expect.objectContaining({ label: 'Eggs' })])
    );
  });
});
