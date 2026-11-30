import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import PlannerPage from '@/app/planner/page';
import { readLocal, writeLocal } from '@/lib/localDb';
import { addDays, isoDate, startOfWeek } from '@/lib/week';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
import { router, signedIn } from '../utils/nextMocks';

const weekStart = isoDate(startOfWeek(new Date()));
const today = isoDate(new Date());
const nextWeek = isoDate(addDays(weekStart, 7));
const cacheKey = `planner.week.${weekStart}`;

const entries = [
  { id: 'p1', date: weekStart, time: '18:45', recipe: { id: 'r1', title: 'Pancakes', description: 'Fluffy' } },
  { id: 'p2', date: today, recipe: { id: 'r2', title: 'Soup' } },
];
const recipes = [
  { id: 'r1', title: 'Pancakes' },
  { id: 'r2', title: 'Soup' },
];

type Handler = (url: string, init: RequestInit) => Response;

const weekLoaded: Handler = () => jsonResponse({ success: true, data: entries });

function setup(handler: Handler = weekLoaded, { authenticated = true } = {}) {
  if (authenticated) signedIn();
  const fetchMock = stubFetch((url, init) => {
    if (url === '/api/recipes') return jsonResponse({ success: true, data: recipes });
    return handler(url, init);
  });
  renderWithProviders(<PlannerPage />);
  return { fetchMock, user: userEvent.setup() };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('PlannerPage', () => {
  it('loads the current week, caches it and opens a recipe', async () => {
    const { fetchMock, user } = setup();
    const pancakes = await screen.findByText('Pancakes');
    expect(screen.getByText('18:45')).toBeInTheDocument();
    expect(screen.getByText('Soup')).toBeInTheDocument();
    expect(screen.getAllByText(tr('planner.dayEmpty')).length).toBeGreaterThan(0);
    expect(screen.getByText(tr('planner.today'))).toBeInTheDocument();
    await waitFor(async () => expect(await readLocal('u1', cacheKey)).toEqual(entries));

    const [load] = fetchCalls(fetchMock, 'GET', '/api/meal-plans');
    expect(load.url).toBe(`/api/meal-plans?from=${weekStart}&to=${isoDate(addDays(weekStart, 6))}`);

    await user.click(pancakes);
    expect(router.push).toHaveBeenCalledWith('/recipes/r1');
  });

  it('navigates between weeks and back to this week', async () => {
    const { fetchMock, user } = setup(() => jsonResponse({ success: true, data: [] }));
    await screen.findAllByText(tr('planner.dayEmpty'));
    const loadsBefore = fetchCalls(fetchMock, 'GET', `/api/meal-plans?from=${weekStart}`).length;

    await user.click(screen.getByRole('button', { name: tr('planner.nextWeek') }));
    await waitFor(() =>
      expect(fetchCalls(fetchMock, 'GET', `/api/meal-plans?from=${nextWeek}`)).toHaveLength(1)
    );

    await user.click(screen.getByRole('button', { name: tr('planner.thisWeek') }));
    await waitFor(() =>
      expect(fetchCalls(fetchMock, 'GET', `/api/meal-plans?from=${weekStart}`)).toHaveLength(loadsBefore + 1)
    );

    await user.click(screen.getByRole('button', { name: tr('planner.previousWeek') }));
    const previous = isoDate(addDays(weekStart, -7));
    await waitFor(() =>
      expect(fetchCalls(fetchMock, 'GET', `/api/meal-plans?from=${previous}`)).toHaveLength(1)
    );
  });

  it('scrolls to a day when its pill is clicked', async () => {
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    const { user } = setup();
    await screen.findByText('Pancakes');
    const day = new Date(`${weekStart}T00:00:00`).getDate();
    await user.click(screen.getByRole('button', { name: new RegExp(`\\b${day}\\b`) }));
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' });
  });

  it('shows the backend error when nothing is cached', async () => {
    const { user } = setup(() => jsonResponse({ success: false, error: 'Boom' }, 500));
    expect(await screen.findByText('Boom')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByText('Boom')).not.toBeInTheDocument();
  });

  it('falls back to the cached week when loading fails', async () => {
    await writeLocal('u1', cacheKey, entries);
    setup(() => {
      throw new TypeError('offline');
    });
    expect(await screen.findByText('Pancakes')).toBeInTheDocument();
    expect(screen.getByText(tr('offline.cachedRecipes'))).toBeInTheDocument();
  });

  it('redirects to login when the session expired', async () => {
    setup(() => jsonResponse({ success: false }, 401));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=%2Fplanner'));
  });

  it('redirects signed-out users and renders nothing', async () => {
    const { fetchMock } = setup(weekLoaded, { authenticated: false });
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=%2Fplanner'));
    expect(screen.queryByText(tr('planner.title'))).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('shows the cached week read-only for signed-out users offline', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    window.localStorage.setItem('recipe-book.lastUserId', 'u1');
    await writeLocal('u1', cacheKey, entries);
    setup(weekLoaded, { authenticated: false });
    expect(await screen.findByText('Pancakes')).toBeInTheDocument();
    expect(screen.getByText(tr('offline.cachedRecipes'))).toBeInTheDocument();
    for (const button of screen.getAllByRole('button', { name: tr('planner.addMeal') })) {
      expect(button).toBeDisabled();
    }
    expect(screen.getByRole('button', { name: tr('planner.removeAria', { title: 'Soup' }) })).toBeDisabled();
  });

  it('removes a meal and updates the cache', async () => {
    const { fetchMock, user } = setup((url, init) =>
      init.method === 'DELETE' ? jsonResponse({ success: true }) : weekLoaded(url, init)
    );
    await screen.findByText('Pancakes');
    await user.click(screen.getByRole('button', { name: tr('planner.removeAria', { title: 'Pancakes' }) }));
    await waitFor(() => expect(screen.queryByText('Pancakes')).not.toBeInTheDocument());
    expect(fetchCalls(fetchMock, 'DELETE', '/api/meal-plans')[0].url).toBe('/api/meal-plans?id=p1');
    await waitFor(async () => expect(await readLocal('u1', cacheKey)).toEqual([entries[1]]));
  });

  it('keeps the meal and shows an error when removing fails', async () => {
    const { user } = setup((url, init) =>
      init.method === 'DELETE' ? new Response('nope', { status: 500 }) : weekLoaded(url, init)
    );
    await screen.findByText('Pancakes');
    await user.click(screen.getByRole('button', { name: tr('planner.removeAria', { title: 'Soup' }) }));
    expect(await screen.findByText(tr('planner.updateFailed'))).toBeInTheDocument();
    expect(screen.getByText('Soup')).toBeInTheDocument();
  });

  it('opens a pre-filled Google Calendar event', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null);
    const { user } = setup();
    await screen.findByText('Pancakes');
    await user.click(screen.getByRole('button', { name: tr('planner.calendarAria', { title: 'Pancakes' }) }));
    expect(open).toHaveBeenCalledWith(expect.any(String), '_blank', 'noopener,noreferrer');
    const url = new URL(open.mock.calls[0][0] as string);
    expect(url.hostname).toBe('calendar.google.com');
    expect(url.searchParams.get('text')).toBe('Pancakes');
    expect(url.searchParams.get('details')).toContain('Fluffy');
    expect(url.searchParams.get('details')).toContain('/recipes/r1');
  });

  it('adds a meal through the dialog and reloads the week', async () => {
    const { fetchMock, user } = setup((url, init) =>
      init.method === 'POST' ? jsonResponse({ success: true }) : weekLoaded(url, init)
    );
    await screen.findByText('Pancakes');
    const loadsBefore = fetchCalls(fetchMock, 'GET', '/api/meal-plans').length;
    await user.click(screen.getAllByRole('button', { name: tr('planner.addMeal') })[0]);

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByLabelText(tr('planner.dateLabel'))).toHaveValue(weekStart);
    await user.click(within(dialog).getByLabelText(tr('planner.recipeLabel')));
    await user.click(await screen.findByRole('option', { name: 'Soup' }));
    await user.click(within(dialog).getByRole('button', { name: tr('planner.addToPlan') }));

    expect(await screen.findByText(tr('planner.added', { title: 'Soup' }))).toBeInTheDocument();
    expect(fetchCalls(fetchMock, 'POST', '/api/meal-plans')[0].body).toEqual({ recipeId: 'r2', date: weekStart });
    await waitFor(() => expect(fetchCalls(fetchMock, 'GET', '/api/meal-plans')).toHaveLength(loadsBefore + 1));
  });
});
