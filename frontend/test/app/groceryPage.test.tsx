import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import GroceryPage from '@/app/grocery/page';
import { readOffline, writeOffline } from '@/lib/offlineStore';
import type { GroceryItem, PendingOp } from '@/lib/groceryOffline';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
import { router, signedIn } from '../utils/nextMocks';

const milk: GroceryItem = { id: 'i1', name: 'Milk', amount: 2, unit: 'l', checked: false };
const salt: GroceryItem = { id: 'i2', name: 'Salt', amount: 0, unit: '', checked: false };
const eggs: GroceryItem = { id: 'i3', name: 'Eggs', amount: 6, unit: '', checked: true };

type Handler = (url: string, init: RequestInit) => Response | undefined;

/** Simulates the grocery API backed by an in-memory list. */
function setup({
  server = [milk, salt, eggs],
  authenticated = true,
  override,
  locale,
}: { server?: GroceryItem[]; authenticated?: boolean; override?: Handler; locale?: 'en' | 'pl' } = {}) {
  if (authenticated) signedIn();
  let items = server.map((item) => ({ ...item }));
  const list = () => jsonResponse({ success: true, data: { id: 'list', items } });

  const fetchMock = stubFetch((url, init) => {
    const custom = override?.(url, init);
    if (custom) return custom;
    if (url.startsWith('/api/ingredients?')) return jsonResponse({ success: true, data: ['Milk', 'Flour'] });
    if (url.startsWith('/api/units?')) return jsonResponse({ success: true, data: ['g', 'ml'] });
    const method = init.method ?? 'GET';
    const id = new URL(url, 'http://x').searchParams.get('id');
    if (method === 'POST') {
      const [added] = JSON.parse(String(init.body)).items;
      items = [...items, { id: `s${items.length + 1}`, checked: false, ...added }];
    } else if (method === 'PATCH') {
      const { checked } = JSON.parse(String(init.body));
      items = items.map((item) => (item.id === id ? { ...item, checked } : item));
    } else if (method === 'DELETE') {
      items = id ? items.filter((item) => item.id !== id) : items.filter((item) => !item.checked);
    }
    return list();
  });

  renderWithProviders(<GroceryPage />, { locale });
  return { fetchMock, user: userEvent.setup() };
}

const row = (name: string) => screen.getByRole('checkbox', { name: new RegExp(name) });
const queued = () => readOffline<PendingOp[]>('grocery.queue') ?? [];

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('GroceryPage', () => {
  it('renders the to-buy and bought sections from the server and caches them', async () => {
    setup();
    expect(await screen.findByText(`${tr('grocery.toBuy')} · 2`)).toBeInTheDocument();
    expect(screen.getByText(`${tr('grocery.bought')} · 1`)).toBeInTheDocument();
    expect(screen.getByText('3 items')).toBeInTheDocument();
    expect(row('Milk')).toHaveTextContent('2 l');
    expect(row('Salt')).toHaveTextContent(/^Salt$/);
    expect(row('Eggs')).toHaveAttribute('aria-checked', 'true');
    await waitFor(() => expect(readOffline('grocery.items')).toHaveLength(3));
    await waitFor(() => expect(readOffline('ingredients')).toEqual(['Milk', 'Flour']));
    await waitFor(() => expect(readOffline('units')).toEqual(['g', 'ml']));
  });

  it('suggests known units for a new item', async () => {
    const { user, fetchMock } = setup({ server: [] });
    await screen.findByText(tr('grocery.empty'));
    const unit = screen.getByRole('combobox', { name: tr('add.unit') });
    await user.type(unit, 'm');
    await user.click(await screen.findByRole('option', { name: 'ml' }));
    expect(unit).toHaveValue('ml');
    expect(fetchMock).toHaveBeenCalledWith('/api/units?locale=en', { cache: 'no-store' });
  });

  it('shows the empty state', async () => {
    setup({ server: [] });
    expect(await screen.findByText(tr('grocery.empty'))).toBeInTheDocument();
  });

  it('adds an item from the form and clears it', async () => {
    const { fetchMock, user } = setup({ server: [] });
    await screen.findByText(tr('grocery.empty'));
    const add = screen.getByRole('button', { name: tr('common.add') });
    expect(add).toBeDisabled();

    const name = screen.getByRole('combobox', { name: tr('grocery.itemName') });
    await user.type(name, 'Butter');
    await user.type(screen.getByLabelText(tr('add.amount')), '250');
    await user.type(screen.getByLabelText(tr('add.unit')), ' g ');
    await user.click(add);

    expect(await screen.findByRole('checkbox', { name: /Butter/ })).toHaveTextContent('250 g');
    expect(name).toHaveValue('');
    expect(name).toHaveFocus();
    await waitFor(() =>
      expect(fetchCalls(fetchMock, 'POST', '/api/grocery')[0]?.body).toEqual({
        items: [{ name: 'Butter', amount: 250, unit: 'g' }],
      })
    );
    await waitFor(() => expect(queued()).toEqual([]));
  });

  it('ticks an item off and sends the change', async () => {
    const { fetchMock, user } = setup();
    await screen.findByText('Milk');
    await user.click(row('Milk'));
    expect(row('Milk')).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByText(`${tr('grocery.bought')} · 2`)).toBeInTheDocument();
    await waitFor(() => {
      const [patch] = fetchCalls(fetchMock, 'PATCH', '/api/grocery');
      expect(patch.url).toBe('/api/grocery?id=i1');
      expect(patch.body).toEqual({ checked: true });
    });
  });

  it('removes an item and clears checked ones', async () => {
    const { fetchMock, user } = setup();
    await screen.findByText('Milk');
    await user.click(screen.getByRole('button', { name: tr('grocery.removeAria', { name: 'Salt' }) }));
    expect(screen.queryByText('Salt')).not.toBeInTheDocument();
    await waitFor(() => expect(fetchCalls(fetchMock, 'DELETE', '/api/grocery?id=i2')).toHaveLength(1));

    await user.click(screen.getByRole('button', { name: tr('grocery.clearChecked') }));
    expect(screen.queryByText('Eggs')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: tr('grocery.clearChecked') })).toBeDisabled();
    await waitFor(() =>
      expect(fetchCalls(fetchMock, 'DELETE', '/api/grocery?checked=true')).toHaveLength(1)
    );
  });

  it('marks and unmarks all items', async () => {
    const { fetchMock, user } = setup();
    await screen.findByText('Milk');
    await user.click(screen.getByRole('button', { name: tr('grocery.markAll') }));
    expect(screen.getAllByRole('checkbox', { checked: true })).toHaveLength(3);
    await waitFor(() => expect(fetchCalls(fetchMock, 'PATCH', '/api/grocery')).toHaveLength(2));

    await user.click(screen.getByRole('button', { name: tr('grocery.unmarkAll') }));
    expect(screen.queryAllByRole('checkbox', { checked: true })).toHaveLength(0);
    await waitFor(() => expect(fetchCalls(fetchMock, 'PATCH', '/api/grocery')).toHaveLength(5));
  });

  it('works offline from the cache, queues changes and replays them when back online', async () => {
    const onLine = vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    writeOffline('grocery.items', [milk]);
    const { fetchMock, user } = setup();

    const milkRow = await screen.findByRole('checkbox', { name: /Milk/ });
    await waitFor(() => expect(screen.getByText(tr('offline.label'))).toBeInTheDocument());
    const callsBefore = fetchMock.mock.calls.length;
    await user.click(milkRow);
    expect(row('Milk')).toHaveAttribute('aria-checked', 'true');
    expect(queued()).toEqual([{ kind: 'toggle', itemId: 'i1', checked: true }]);
    expect(fetchMock).toHaveBeenCalledTimes(callsBefore);

    onLine.mockReturnValue(true);
    act(() => {
      window.dispatchEvent(new Event('online'));
    });

    await waitFor(() => expect(fetchCalls(fetchMock, 'PATCH', '/api/grocery?id=i1')).toHaveLength(1));
    await waitFor(() => expect(queued()).toEqual([]));
  });

  it('keeps changes queued while the server is unreachable', async () => {
    const { fetchMock, user } = setup({
      override: (url, init) => {
        if (init.method === 'PATCH') throw new TypeError('Failed to fetch');
        return undefined;
      },
    });
    await screen.findByText('Milk');
    await user.click(row('Salt'));
    await waitFor(() => expect(fetchCalls(fetchMock, 'PATCH', '/api/grocery')).toHaveLength(1));
    expect(queued()).toEqual([{ kind: 'toggle', itemId: 'i2', checked: true }]);
    expect(row('Salt')).toHaveAttribute('aria-checked', 'true');
  });

  it('shows the sync error when the list cannot be refreshed', async () => {
    writeOffline('grocery.items', [milk]);
    const { user } = setup({
      override: (url, init) =>
        url === '/api/grocery' && !init.method ? jsonResponse({ success: false }, 500) : undefined,
      locale: 'pl',
    });
    expect(await screen.findByText(tr('grocery.syncError', {}, 'pl'))).toBeInTheDocument();
    expect(screen.getByText('Milk')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText(tr('grocery.syncError', {}, 'pl'))).not.toBeInTheDocument();
  });

  it('redirects to login when the session expired', async () => {
    setup({ override: () => jsonResponse({ success: false }, 401) });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=%2Fgrocery'));
  });

  it('redirects signed-out users when online', async () => {
    const { fetchMock } = setup({ authenticated: false });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=%2Fgrocery'));
    expect(screen.queryByText(tr('grocery.title'))).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps the cached list usable for signed-out users offline', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    writeOffline('grocery.items', [milk, eggs]);
    writeOffline('grocery.queue', [{ kind: 'remove', itemId: 'gone' }]);
    setup({ authenticated: false });
    expect(await screen.findByText('Milk')).toBeInTheDocument();
    const bought = screen.getByText(`${tr('grocery.bought')} · 1`).parentElement as HTMLElement;
    expect(within(bought).getByText('Eggs')).toBeInTheDocument();
  });
});
