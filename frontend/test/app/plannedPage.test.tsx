import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PlannedPage from '@/app/planned/page';
import { readLocal, writeLocal } from '@/lib/localDb';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
import { router, signedIn } from '../utils/nextMocks';

const planned = [
  { id: 'r1', title: 'Pancakes', ingredients: [{ name: 'Flour', amount: 200, unit: 'g' }] },
  { id: 'r2', title: 'Water', ingredients: [] },
];

type Handler = (url: string, init: RequestInit) => Response;

function setup(handler: Handler, { authenticated = true } = {}) {
  if (authenticated) signedIn();
  const fetchMock = stubFetch((url, init) => {
    if (url.startsWith('/api/grocery')) return jsonResponse({ success: true, data: { id: 'l', items: [] } });
    return handler(url, init);
  });
  renderWithProviders(<PlannedPage />);
  return { fetchMock, user: userEvent.setup() };
}

const loaded: Handler = () => jsonResponse({ success: true, data: planned });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PlannedPage', () => {
  it('lists planned recipes, caches them and opens one', async () => {
    const { user } = setup(loaded);
    await user.click(await screen.findByRole('heading', { name: 'Pancakes' }));
    expect(router.push).toHaveBeenCalledWith('/recipes/r1');
    await waitFor(async () => expect(await readLocal('u1', 'planned.list')).toEqual(planned));
    expect(screen.getByRole('button', { name: tr('grocery.addAria', { title: 'Water' }) })).toBeDisabled();
  });

  it('shows the empty state with a link to the recipes', async () => {
    const { user } = setup(() => jsonResponse({ success: true, data: [] }));
    await user.click(await screen.findByRole('button', { name: tr('planned.empty.cta') }));
    expect(router.push).toHaveBeenCalledWith('/recipes');
  });

  it('shows the load error when nothing is cached', async () => {
    setup(() => jsonResponse({ success: false }, 500));
    expect(await screen.findByText(tr('planned.loadError'))).toBeInTheDocument();
    expect(screen.getByText(tr('planned.empty.title'))).toBeInTheDocument();
  });

  it('falls back to the cached list when loading fails', async () => {
    await writeLocal('u1', 'planned.list', planned);
    setup(() => {
      throw new TypeError('offline');
    });
    expect(await screen.findByRole('heading', { name: 'Pancakes' })).toBeInTheDocument();
    expect(screen.getByText(tr('offline.cachedRecipes'))).toBeInTheDocument();
  });

  it('redirects to login when the session expired', async () => {
    setup(() => jsonResponse({}, 401));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=%2Fplanned'));
  });

  it('shows the cached list offline without a session', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.localStorage.setItem('recipe-book.lastUserId', 'u1');
    await writeLocal('u1', 'planned.list', planned);
    const { fetchMock } = setup(loaded, { authenticated: false });
    expect(await screen.findByRole('heading', { name: 'Pancakes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: tr('planned.removeAria', { title: 'Pancakes' }) })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('removes a recipe using the list the server returns', async () => {
    const { fetchMock, user } = setup((_url, init) =>
      init.method === 'DELETE' ? jsonResponse({ success: true, data: [planned[1]] }) : loaded(_url, init)
    );
    await user.click(await screen.findByRole('button', { name: tr('planned.removeAria', { title: 'Pancakes' }) }));

    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Pancakes' })).not.toBeInTheDocument());
    expect(fetchCalls(fetchMock, 'DELETE', '/api/planned')[0].url).toBe('/api/planned?id=r1');
    await waitFor(async () => expect(await readLocal('u1', 'planned.list')).toEqual([planned[1]]));
  });

  it('filters locally when the server returns no list, and reports failures', async () => {
    let fail = false;
    const { user } = setup((url, init) => {
      if (init.method !== 'DELETE') return loaded(url, init);
      return fail ? jsonResponse({ success: false, error: 'Locked' }, 409) : jsonResponse({ success: true });
    });
    await user.click(await screen.findByRole('button', { name: tr('planned.removeAria', { title: 'Water' }) }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Water' })).not.toBeInTheDocument());

    fail = true;
    await user.click(screen.getByRole('button', { name: tr('planned.removeAria', { title: 'Pancakes' }) }));
    expect(await screen.findByText('Locked')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Pancakes' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: tr('common.close') }));
    await waitFor(() => expect(screen.queryByText('Locked')).not.toBeInTheDocument());
  });

  it('adds a planned recipe to the shopping list', async () => {
    const { fetchMock, user } = setup(loaded);
    await user.click(await screen.findByRole('button', { name: tr('grocery.addAria', { title: 'Pancakes' }) }));
    await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: tr('common.add') }));

    expect(await screen.findByText(tr('grocery.added.one', { count: 1 }))).toBeInTheDocument();
    expect(fetchCalls(fetchMock, 'POST', '/api/grocery')[0].body).toEqual({
      items: [{ name: 'Flour', amount: 200, unit: 'g', recipeId: 'r1' }],
    });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: tr('grocery.viewList') }));
    expect(router.push).toHaveBeenCalledWith('/grocery');
  });
});
