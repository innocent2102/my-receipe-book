import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RecipesPage from '@/app/recipes/page';
import { downloadRecipeExport } from '@/lib/recipeExport';
import { applyServerRecipes, getLocalRecipes, getOutbox, type LocalRecipe } from '@/lib/localDb';
import { isoDate } from '@/lib/week';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
import { router, signedIn } from '../utils/nextMocks';

vi.mock('@/lib/recipeExport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/recipeExport')>()),
  downloadRecipeExport: vi.fn(),
  exportDateStamp: () => '2024-05-06',
}));

const recipes = [
  {
    id: 'r1',
    title: 'Pancakes',
    description: 'Sunday breakfast',
    ingredients: [{ name: 'Flour', amount: 200, unit: 'g' }],
    tags: ['sweet'],
  },
  { id: 'r2', title: 'Tomato soup', ingredients: [{ name: 'Tomato', amount: 4, unit: '' }], tags: ['dinner'] },
  { id: 'r3', title: 'Plain water' },
];

type Handler = (url: string, init: RequestInit) => Response | undefined;

/** Puts the recipes in the signed-in user's on-device database, as if synced earlier. */
const seedDevice = () => applyServerRecipes('u1', recipes as unknown as LocalRecipe[]);

/** Default backend: the recipe list, a grocery list and meal plans. */
function setup(handler: Handler = () => undefined, { authenticated = true } = {}) {
  if (authenticated) signedIn();
  const fetchMock = stubFetch((url, init) => {
    const custom = handler(url, init);
    if (custom) return custom;
    const method = init.method ?? 'GET';
    if (url === '/api/ai-features') {
      return jsonResponse({
        success: true,
        data: { url_import_fallback: true, url_import_retry: true, photo_import: true },
      });
    }
    if (url.startsWith('/api/grocery')) return jsonResponse({ success: true, data: { id: 'l', items: [] } });
    if (url.startsWith('/api/meal-plans')) return jsonResponse({ success: true }, 201);
    if (url === '/api/recipes' && method === 'GET') return jsonResponse({ success: true, data: recipes });
    if (url.startsWith('/api/recipes?id=') && method === 'DELETE') return jsonResponse({ success: true });
    throw new Error(`Unexpected ${method} ${url}`);
  });
  const view = renderWithProviders(<RecipesPage />);
  return { ...view, fetchMock, user: userEvent.setup() };
}

const loadedTitle = () => screen.findByRole('heading', { name: 'Pancakes' });
const moreMenu = () => screen.getByRole('button', { name: tr('recipes.moreActions') });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(downloadRecipeExport).mockReset();
});

describe('RecipesPage', () => {
  describe('loading', () => {
    it('lists recipes with their count, caches them and opens one', async () => {
      const { user } = setup();
      await user.click(await loadedTitle());
      expect(router.push).toHaveBeenCalledWith('/recipes/r1');
      expect(screen.getByText(tr('recipes.collectionCount.other', { count: 3 }))).toBeInTheDocument();
      await waitFor(async () => expect((await getLocalRecipes('u1')).map((r) => r.id).sort()).toEqual(['r1', 'r2', 'r3']));
    });

    it('shows the empty state with create and import actions', async () => {
      const { user } = setup((url, init) =>
        url === '/api/recipes' && !init.method ? jsonResponse({ success: true, data: [] }) : undefined
      );
      await user.click(await screen.findByRole('button', { name: tr('recipes.empty.cta') }));
      expect(router.push).toHaveBeenCalledWith('/recipes/add');
      expect(screen.queryByRole('searchbox')).not.toBeInTheDocument();
    });

    it('shows the load error and help text', async () => {
      setup((url, init) =>
        url === '/api/recipes' && !init.method ? jsonResponse({ success: false, error: 'DB down' }, 500) : undefined
      );
      expect(await screen.findByText('DB down')).toBeInTheDocument();
      expect(screen.getByText(tr('recipes.loadErrorHelp'))).toBeInTheDocument();
    });

    it('falls back to the cached list when loading fails', async () => {
      await seedDevice();
      setup((url, init) =>
        url === '/api/recipes' && !init.method ? jsonResponse({ success: false }, 502) : undefined
      );
      expect(await loadedTitle()).toBeInTheDocument();
      expect(await screen.findByText(tr('offline.cachedRecipes'))).toBeInTheDocument();
    });

    it('redirects to login when the session expired', async () => {
      setup((url, init) => (url === '/api/recipes' && !init.method ? jsonResponse({}, 401) : undefined));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=/recipes'));
    });

    it('works from the on-device database when offline without a session', async () => {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      window.localStorage.setItem('recipe-book.lastUserId', 'u1');
      await seedDevice();
      const { fetchMock } = setup(undefined, { authenticated: false });

      expect(await loadedTitle()).toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: tr('planner.addAria', { title: 'Pancakes' }) })).toBeDisabled();
      // Edits and deletions are saved on the device and synced later.
      expect(screen.getByRole('button', { name: tr('recipes.deleteAria', { title: 'Pancakes' }) })).toBeEnabled();
      expect(screen.getByText(tr('recipes.newRecipe'))).toBeInTheDocument();
      expect(screen.queryByText(tr('recipes.inspire.title'))).not.toBeInTheDocument();
    });
  });

  describe('search', () => {
    it('matches every term across title, description, ingredients and tags', async () => {
      const { user } = setup();
      await loadedTitle();
      const search = screen.getByRole('searchbox', { name: tr('recipes.search.label') });

      await user.type(search, 'flour sunday');
      expect(screen.getByRole('heading', { name: 'Pancakes' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Tomato soup' })).not.toBeInTheDocument();
      expect(screen.getByText(tr('recipes.search.results.one', { count: 1 }))).toBeInTheDocument();

      await user.clear(search);
      await user.type(search, 'DINNER');
      expect(screen.getByRole('heading', { name: 'Tomato soup' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Pancakes' })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: tr('recipes.search.clear') }));
      expect(screen.getByRole('heading', { name: 'Pancakes' })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Plain water' })).toBeInTheDocument();
    });

    it('shows a no-results message that clears the search', async () => {
      const { user } = setup();
      await loadedTitle();
      await user.type(screen.getByRole('searchbox'), '  sushi ');
      expect(screen.getByText(tr('recipes.search.noResults.body', { query: 'sushi' }))).toBeInTheDocument();

      const clearButtons = screen.getAllByRole('button', { name: tr('recipes.search.clear') });
      await user.click(clearButtons[clearButtons.length - 1]);
      expect(screen.getByRole('searchbox')).toHaveValue('');
      expect(screen.getByRole('heading', { name: 'Pancakes' })).toBeInTheDocument();
    });

    it('filters by a tag clicked on a card, together with the search', async () => {
      const { user } = setup();
      await loadedTitle();
      const tagChip = () => screen.getByRole('button', { name: tr('recipes.tagFilter.showAria', { tag: 'Sweet' }) });

      await user.click(tagChip());
      expect(router.push).not.toHaveBeenCalled();
      expect(screen.getByText(tr('recipes.tagFilter.active', { tag: 'Sweet' }))).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Pancakes' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Tomato soup' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Plain water' })).not.toBeInTheDocument();
      expect(screen.getByText(tr('recipes.search.results.one', { count: 1 }))).toBeInTheDocument();

      // Clicking the active tag again removes the filter.
      await user.click(tagChip());
      expect(screen.queryByText(tr('recipes.tagFilter.active', { tag: 'Sweet' }))).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Plain water' })).toBeInTheDocument();

      await user.click(tagChip());
      await user.type(screen.getByRole('searchbox'), 'tomato');
      expect(screen.getByText(tr('recipes.search.noResults.body', { query: 'tomato #sweet' }))).toBeInTheDocument();
      const clearButtons = screen.getAllByRole('button', { name: tr('recipes.search.clear') });
      await user.click(clearButtons[clearButtons.length - 1]);
      expect(screen.getByRole('searchbox')).toHaveValue('');
      expect(screen.getByRole('heading', { name: 'Tomato soup' })).toBeInTheDocument();
      expect(screen.queryByText(tr('recipes.tagFilter.active', { tag: 'Sweet' }))).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: tr('recipes.tagFilter.showAria', { tag: 'Dinner' }) }));
      expect(screen.queryByRole('heading', { name: 'Pancakes' })).not.toBeInTheDocument();
      await user.click(screen.getByLabelText(tr('recipes.tagFilter.clear')));
      expect(screen.getByRole('heading', { name: 'Pancakes' })).toBeInTheDocument();
    });
  });

  describe('pagination', () => {
    const many = Array.from({ length: 30 }, (_, index) => ({
      id: `m${index + 1}`,
      title: `Dish ${String(index + 1).padStart(2, '0')}`,
      tags: index % 2 ? ['odd'] : ['even'],
    }));
    const setupMany = () =>
      setup((url, init) => (url === '/api/recipes' && !init.method ? jsonResponse({ success: true, data: many }) : undefined));
    const shownTitles = () => screen.getAllByRole('heading', { name: /^Dish / }).map((heading) => heading.textContent);
    const range = (from: number, to: number, total: number) => tr('recipes.pagination.range', { from, to, total });
    const perPage = () => screen.getByRole('combobox', { name: tr('recipes.pagination.perPage') });

    it('shows one page at a time and moves between pages', async () => {
      const { user } = setupMany();
      await screen.findAllByRole('heading', { name: /^Dish / });

      const firstPage = shownTitles();
      expect(firstPage).toHaveLength(12);
      expect(screen.getByText(range(1, 12, 30))).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: tr('recipes.pagination.page', { page: 3 }) }));
      expect(shownTitles()).toHaveLength(6);
      expect(screen.getByText(range(25, 30, 30))).toBeInTheDocument();
      expect(screen.getByRole('button', { name: tr('recipes.pagination.current', { page: 3 }) })).toHaveAttribute(
        'aria-current'
      );

      await user.click(screen.getByRole('button', { name: tr('recipes.pagination.previous') }));
      expect(screen.getByText(range(13, 24, 30))).toBeInTheDocument();
      expect(shownTitles().some((title) => firstPage.includes(title))).toBe(false);
    });

    it('lets the user pick the page size, remembers it and starts again from the first page', async () => {
      const { user, unmount } = setupMany();
      await screen.findAllByRole('heading', { name: /^Dish / });
      await user.click(screen.getByRole('button', { name: tr('recipes.pagination.page', { page: 2 }) }));

      await user.click(perPage());
      expect(screen.getAllByRole('option').map((option) => option.textContent)).toEqual(['12', '24', '48', '96']);
      await user.click(screen.getByRole('option', { name: '24' }));

      expect(shownTitles()).toHaveLength(24);
      expect(screen.getByText(range(1, 24, 30))).toBeInTheDocument();
      expect(window.localStorage.getItem('recipe-book.recipesPerPage')).toBe('24');

      unmount();
      setupMany();
      await screen.findAllByRole('heading', { name: /^Dish / });
      await waitFor(() => expect(shownTitles()).toHaveLength(24));
    });

    it('returns to the first page when the search or tag changes', async () => {
      const { user } = setupMany();
      await screen.findAllByRole('heading', { name: /^Dish / });
      await user.click(screen.getByRole('button', { name: tr('recipes.pagination.page', { page: 3 }) }));

      await user.type(screen.getByRole('searchbox'), 'dish');
      expect(screen.getByText(range(1, 12, 30))).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: tr('recipes.pagination.page', { page: 2 }) }));
      await user.click(screen.getAllByRole('button', { name: tr('recipes.tagFilter.showAria', { tag: 'Odd' }) })[0]);
      expect(screen.getByText(range(1, 12, 15))).toBeInTheDocument();
    });

    it('returns to the same page, search and scroll position after editing a recipe', async () => {
      const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(640);
      const { user, unmount } = setupMany();
      await screen.findAllByRole('heading', { name: /^Dish / });
      await user.type(screen.getByRole('searchbox'), 'dish');
      await user.click(screen.getByRole('button', { name: tr('recipes.pagination.page', { page: 2 }) }));
      const title = shownTitles()[0]!;
      await user.click(screen.getByRole('button', { name: tr('recipes.editAria', { title }) }));
      expect(router.push).toHaveBeenCalledWith(`/recipes/${many.find((r) => r.title === title)!.id}/edit`);
      unmount();

      // Back on the list, e.g. via the recipe page's back button after saving.
      const second = setupMany();
      await waitFor(() => expect(screen.getByText(range(13, 24, 30))).toBeInTheDocument());
      expect(screen.getByRole('searchbox')).toHaveValue('dish');
      await waitFor(() => expect(scrollTo).toHaveBeenCalledWith(0, 640));
      second.unmount();

      // The position is restored once; a later visit starts from the top again.
      scrollTo.mockClear();
      setupMany();
      await screen.findAllByRole('heading', { name: /^Dish / });
      expect(screen.getByText(range(1, 12, 30))).toBeInTheDocument();
      expect(screen.getByRole('searchbox')).toHaveValue('');
      expect(scrollTo).not.toHaveBeenCalled();
    });

    it('hides the controls when every recipe fits on the smallest page', async () => {
      setup();
      await loadedTitle();
      expect(screen.queryByRole('navigation', { name: tr('recipes.pagination.label') })).not.toBeInTheDocument();
    });
  });

  describe('deleting', () => {
    it('confirms before deleting and removes the card', async () => {
      const { fetchMock, user } = setup();
      await user.click(await screen.findByRole('button', { name: tr('recipes.deleteAria', { title: 'Pancakes' }) }));
      const dialog = await screen.findByRole('dialog', { name: tr('recipes.delete.title') });
      expect(dialog).toHaveTextContent(tr('recipes.delete.body', { title: 'Pancakes' }));

      await user.click(within(dialog).getByRole('button', { name: tr('common.delete') }));

      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Pancakes' })).not.toBeInTheDocument());
      expect(fetchCalls(fetchMock, 'DELETE', '/api/recipes')[0].url).toBe('/api/recipes?id=r1');
    });

    it('can be cancelled', async () => {
      const { fetchMock, user } = setup();
      await user.click(await screen.findByRole('button', { name: tr('recipes.deleteAria', { title: 'Pancakes' }) }));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: tr('common.cancel') }));
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(fetchCalls(fetchMock, 'DELETE', '/api/recipes')).toHaveLength(0);
    });

    it.each([
      ['404', () => jsonResponse({}, 404), tr('recipes.delete.notFound')],
      ['other errors', () => jsonResponse({}, 500), tr('recipes.delete.failed')],
      ['a backend message', () => jsonResponse({ error: 'In use' }, 409), 'In use'],
    ])('keeps the dialog open and explains %s', async (_label, respond, message) => {
      const { user } = setup((url, init) =>
        url.startsWith('/api/recipes?id=') && init.method === 'DELETE' ? (respond as () => Response)() : undefined
      );
      await user.click(await screen.findByRole('button', { name: tr('recipes.deleteAria', { title: 'Pancakes' }) }));
      const dialog = await screen.findByRole('dialog');
      await user.click(within(dialog).getByRole('button', { name: tr('common.delete') }));
      expect(await within(dialog).findByText(message)).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Pancakes', hidden: true })).toBeInTheDocument();
    });

    it('keeps the deletion on the device when the server cannot be reached', async () => {
      const { user } = setup((url, init) => {
        if (url.startsWith('/api/recipes?id=') && init.method === 'DELETE') throw new TypeError('offline');
        return undefined;
      });
      await user.click(await screen.findByRole('button', { name: tr('recipes.deleteAria', { title: 'Pancakes' }) }));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: tr('common.delete') }));

      expect(await screen.findByText(tr('offline.changesQueued'))).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Pancakes' })).not.toBeInTheDocument();
      expect(await getOutbox('u1')).toEqual([expect.objectContaining({ recipeId: 'r1', kind: 'delete' })]);
    });

    it('redirects to login when the session expired', async () => {
      const { user } = setup((url, init) =>
        url.startsWith('/api/recipes?id=') && init.method === 'DELETE' ? jsonResponse({}, 401) : undefined
      );
      await user.click(await screen.findByRole('button', { name: tr('recipes.deleteAria', { title: 'Pancakes' }) }));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: tr('common.delete') }));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=/recipes'));
    });
  });

  describe('bulk deleting', () => {
    const bulkReply = (respond: () => Response): Handler => (url, init) =>
      url === '/api/recipes/bulk-delete' && init.method === 'POST' ? respond() : undefined;
    const itemCheckbox = (title: string) =>
      screen.getByRole('checkbox', { name: tr('recipes.select.itemAria', { title }) });
    const selectAll = () => screen.getByRole('checkbox', { name: tr('recipes.select.all') });

    async function selectAndConfirm(user: ReturnType<typeof userEvent.setup>, titles: string[]) {
      await user.click(await screen.findByRole('button', { name: tr('recipes.select.start') }));
      for (const title of titles) await user.click(itemCheckbox(title));
      await user.click(screen.getByRole('button', { name: tr('recipes.bulkDelete.action') }));
      return screen.findByRole('dialog', { name: tr('recipes.bulkDelete.title') });
    }

    it('toggles cards instead of opening them and hides the per-card actions', async () => {
      const { user } = setup();
      await loadedTitle();
      await user.click(screen.getByRole('button', { name: tr('recipes.select.start') }));

      expect(screen.queryByRole('button', { name: tr('recipes.deleteAria', { title: 'Pancakes' }) })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: tr('recipes.newRecipe') })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: tr('recipes.bulkDelete.action') })).toBeDisabled();

      await user.click(screen.getByRole('heading', { name: 'Pancakes' }));
      expect(router.push).not.toHaveBeenCalled();
      expect(itemCheckbox('Pancakes')).toBeChecked();
      expect(selectAll()).toHaveAttribute('data-indeterminate', 'true');
      expect(screen.getByText(tr('recipes.select.count.one', { count: 1 }))).toBeInTheDocument();

      await user.click(itemCheckbox('Pancakes'));
      expect(itemCheckbox('Pancakes')).not.toBeChecked();

      await user.click(screen.getByRole('button', { name: tr('recipes.select.cancel') }));
      expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: tr('recipes.deleteAria', { title: 'Pancakes' }) })).toBeInTheDocument();
    });

    it('selects all recipes matching the search and clears them again', async () => {
      const { user } = setup();
      await loadedTitle();
      await user.type(screen.getByRole('searchbox'), 'o');
      await user.click(screen.getByRole('button', { name: tr('recipes.select.start') }));

      await user.click(selectAll());
      expect(itemCheckbox('Tomato soup')).toBeChecked();
      expect(screen.getByText(tr('recipes.select.count.other', { count: 2 }))).toBeInTheDocument();
      expect(selectAll()).toBeChecked();

      await user.click(selectAll());
      expect(itemCheckbox('Tomato soup')).not.toBeChecked();
      expect(screen.getByText(tr('recipes.select.count.other', { count: 0 }))).toBeInTheDocument();
    });

    it('confirms, deletes the selected recipes and reports the result', async () => {
      const { fetchMock, user } = setup(
        bulkReply(() => jsonResponse({ success: true, data: { deleted: ['r1'], notFound: ['r3'] } }))
      );
      const dialog = await selectAndConfirm(user, ['Pancakes', 'Plain water']);
      expect(dialog).toHaveTextContent(tr('recipes.bulkDelete.body.other', { count: 2 }));
      expect(within(dialog).getByText('Pancakes')).toBeInTheDocument();
      expect(within(dialog).getByText('Plain water')).toBeInTheDocument();

      await user.click(within(dialog).getByRole('button', { name: tr('common.delete') }));

      expect(
        await screen.findByText(
          `${tr('recipes.bulkDelete.done.one', { count: 1 })} ${tr('recipes.bulkDelete.missing.one', { count: 1 })}`
        )
      ).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      expect(fetchCalls(fetchMock, 'POST', '/api/recipes/bulk-delete')[0].body).toEqual({ ids: ['r1', 'r3'] });
      expect(screen.queryByRole('heading', { name: 'Pancakes' })).not.toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Plain water' })).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Tomato soup' })).toBeInTheDocument();
      expect((await getLocalRecipes('u1')).map((r) => r.id)).toEqual(['r2']);
      expect(screen.queryByRole('toolbar')).not.toBeInTheDocument();
    });

    it('summarises long selections in the confirmation', async () => {
      const many = Array.from({ length: 7 }, (_, i) => ({ id: `m${i}`, title: `Recipe ${i}` }));
      const { user } = setup((url, init) =>
        url === '/api/recipes' && !init.method ? jsonResponse({ success: true, data: many }) : undefined
      );
      await screen.findByRole('heading', { name: 'Recipe 0' });
      await user.click(screen.getByRole('button', { name: tr('recipes.select.start') }));
      await user.click(selectAll());
      await user.click(screen.getByRole('button', { name: tr('recipes.bulkDelete.action') }));
      const dialog = await screen.findByRole('dialog');
      expect(within(dialog).getAllByRole('listitem')).toHaveLength(5);
      expect(dialog).toHaveTextContent(tr('recipes.bulkDelete.more.other', { count: 2 }));
    });

    it.each([
      ['a backend message', () => jsonResponse({ success: false, error: 'No recipes selected' }, 400), 'No recipes selected'],
      ['other errors', () => jsonResponse({}, 500), tr('recipes.bulkDelete.failed')],
    ])('keeps the dialog open and explains %s', async (_label, respond, message) => {
      const { user } = setup(bulkReply(respond as () => Response));
      const dialog = await selectAndConfirm(user, ['Pancakes']);
      await user.click(within(dialog).getByRole('button', { name: tr('common.delete') }));
      expect(await within(dialog).findByText(message)).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Pancakes', hidden: true })).toBeInTheDocument();
    });

    it('redirects to login when the session expired', async () => {
      const { user } = setup(bulkReply(() => jsonResponse({}, 401)));
      const dialog = await selectAndConfirm(user, ['Pancakes']);
      await user.click(within(dialog).getByRole('button', { name: tr('common.delete') }));
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=/recipes'));
    });

    it('deletes on the device while offline and queues the change for sync', async () => {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      await seedDevice();
      const { fetchMock, user } = setup();
      const dialog = await selectAndConfirm(user, ['Pancakes', 'Plain water']);
      await user.click(within(dialog).getByRole('button', { name: tr('common.delete') }));

      expect(await screen.findByText(new RegExp(tr('offline.changesQueued')))).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'Pancakes' })).not.toBeInTheDocument();
      expect(fetchMock).not.toHaveBeenCalled();
      expect((await getOutbox('u1')).map(({ recipeId, kind }) => ({ recipeId, kind }))).toEqual([
        { recipeId: 'r1', kind: 'delete' },
        { recipeId: 'r3', kind: 'delete' },
      ]);
    });
  });

  describe('card actions', () => {
    it('opens the editor', async () => {
      const { user } = setup();
      await user.click(await screen.findByRole('button', { name: tr('recipes.editAria', { title: 'Tomato soup' }) }));
      expect(router.push).toHaveBeenCalledWith('/recipes/r2/edit');
    });

    it('adds a recipe to the shopping list', async () => {
      const { fetchMock, user } = setup();
      expect(await screen.findByRole('button', { name: tr('grocery.addAria', { title: 'Plain water' }) })).toBeDisabled();
      await user.click(screen.getByRole('button', { name: tr('grocery.addAria', { title: 'Tomato soup' }) }));
      await user.click(within(await screen.findByRole('dialog')).getByRole('button', { name: tr('common.add') }));

      expect(await screen.findByText(tr('grocery.added.one', { count: 1 }))).toBeInTheDocument();
      expect(fetchCalls(fetchMock, 'POST', '/api/grocery')[0].body).toEqual({
        items: [{ name: 'Tomato', amount: 4, unit: '', recipeId: 'r2' }],
      });
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await user.click(screen.getByRole('button', { name: tr('grocery.viewList') }));
      expect(router.push).toHaveBeenCalledWith('/grocery');
    });

    it('plans a meal for today', async () => {
      const { fetchMock, user } = setup();
      await user.click(await screen.findByRole('button', { name: tr('planner.addAria', { title: 'Pancakes' }) }));
      await user.click(await screen.findByRole('button', { name: tr('planner.addToPlan') }));

      expect(await screen.findByText(tr('planner.added', { title: 'Pancakes' }))).toBeInTheDocument();
      expect(fetchCalls(fetchMock, 'POST', '/api/meal-plans')[0].body).toEqual({
        recipeId: 'r1',
        date: isoDate(new Date()),
      });
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
      await user.click(screen.getByRole('button', { name: tr('planner.viewPlan') }));
      expect(router.push).toHaveBeenCalledWith('/planner');
    });

    it('starts a new recipe from the floating button', async () => {
      const { user } = setup();
      await loadedTitle();
      await user.click(screen.getByRole('button', { name: tr('recipes.newRecipe') }));
      expect(router.push).toHaveBeenCalledWith('/recipes/add');
    });
  });

  describe('⋮ menu', () => {
    it('exports all recipes', async () => {
      const { user } = setup();
      await loadedTitle();
      await user.click(moreMenu());
      await user.click(screen.getByRole('menuitem', { name: tr('recipes.exportAll') }));
      expect(downloadRecipeExport).toHaveBeenCalledWith(
        expect.arrayContaining(recipes.map((recipe) => expect.objectContaining(recipe))),
        'my-recipes-2024-05-06'
      );
    });

    it('opens the import-from-link dialog', async () => {
      const { user } = setup();
      await loadedTitle();
      await user.click(moreMenu());
      await user.click(screen.getByRole('menuitem', { name: tr('urlImport.action') }));
      expect(await screen.findByRole('dialog')).toBeInTheDocument();
    });

    it('marks the link import as an AI feature when the user can use the AI fallback', async () => {
      const { user } = setup();
      await loadedTitle();
      await user.click(moreMenu());
      const item = screen.getByRole('menuitem', { name: tr('urlImport.action') });
      await waitFor(() => expect(within(item).getByText(tr('ai.badge'))).toBeInTheDocument());
    });

    it('shows no AI badge when the user has no AI features', async () => {
      const { fetchMock, user } = setup((url) =>
        url === '/api/ai-features'
          ? jsonResponse({ success: true, data: { url_import_fallback: false, url_import_retry: false } })
          : undefined
      );
      await loadedTitle();
      await waitFor(() => expect(fetchCalls(fetchMock, 'GET', '/api/ai-features')).toHaveLength(1));
      await user.click(moreMenu());
      const item = screen.getByRole('menuitem', { name: tr('urlImport.action') });
      expect(within(item).queryByText(tr('ai.badge'))).toBeNull();
      expect(screen.queryByRole('menuitem', { name: tr('photoImport.action') })).toBeNull();
    });

    it('offers the AI photo import and opens its dialog', async () => {
      const { user } = setup();
      await loadedTitle();
      await user.click(moreMenu());
      const item = await screen.findByRole('menuitem', { name: new RegExp(tr('photoImport.action')) });
      expect(within(item).getByText(tr('ai.badge'))).toBeInTheDocument();
      await user.click(item);
      expect(await screen.findByRole('heading', { name: new RegExp(tr('photoImport.title')) })).toBeInTheDocument();
    });

    it('opens the import dialog from the inspiration card', async () => {
      const { user } = setup();
      await loadedTitle();
      await user.click(screen.getByRole('button', { name: tr('recipes.inspire.cta') }));
      expect(await screen.findByRole('dialog')).toBeInTheDocument();
    });

    it('opens the file picker for importing', async () => {
      const { container, user } = setup();
      await loadedTitle();
      const input = container.querySelector('input[type="file"]') as HTMLInputElement;
      const click = vi.spyOn(input, 'click').mockImplementation(() => undefined);
      await user.click(moreMenu());
      await user.click(screen.getByRole('menuitem', { name: tr('common.import') }));
      expect(click).toHaveBeenCalled();
    });
  });

  describe('sharing a link to the app', () => {
    afterEach(() => window.history.replaceState(null, '', '/'));

    it('opens the import dialog and fetches the shared link', async () => {
      window.history.replaceState(null, '', '/recipes?shareTitle=Soup&shareText=Try%20this%20https%3A%2F%2Fexample.com%2Fsoup');
      const { fetchMock } = setup((url) =>
        url === '/api/recipes/from-url'
          ? jsonResponse({ success: true, data: { title: 'Shared soup', ingredients: [], instructions: [] } })
          : undefined
      );
      expect(await screen.findByText('Shared soup')).toBeInTheDocument();
      expect(router.replace).toHaveBeenCalledWith('/recipes');
      expect(fetchCalls(fetchMock, 'POST', '/api/recipes/from-url')).toHaveLength(1);
      expect(screen.getByLabelText(tr('urlImport.urlLabel'))).toHaveValue('https://example.com/soup');
    });

    it('explains when the shared content has no link', async () => {
      window.history.replaceState(null, '', '/recipes?shareText=just%20words');
      setup();
      expect(await screen.findByText(tr('recipes.share.noLink'))).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('keeps the shared link through the login redirect', async () => {
      window.history.replaceState(null, '', '/recipes?shareUrl=https%3A%2F%2Fexample.com%2Fsoup');
      setup(undefined, { authenticated: false });
      await waitFor(() =>
        expect(router.replace).toHaveBeenCalledWith(
          `/login?callbackUrl=${encodeURIComponent('/recipes?shareUrl=https%3A%2F%2Fexample.com%2Fsoup')}`
        )
      );
    });
  });

  describe('importing a file', () => {
    function pick(container: HTMLElement, content: string) {
      const input = container.querySelector('input[type="file"]') as HTMLInputElement;
      fireEvent.change(input, {
        target: { files: [new File([content], 'recipes.json', { type: 'application/json' })] },
      });
    }

    it('posts the file, reports the result and reloads', async () => {
      const payload = { version: 1, recipes: [{ title: 'New' }] };
      const { container, fetchMock } = setup((url) =>
        url === '/api/recipes/import' ? jsonResponse({ success: true, data: { imported: 2, skipped: 1 } }) : undefined
      );
      await loadedTitle();
      const loadsBefore = fetchCalls(fetchMock, 'GET', '/api/recipes').length;
      pick(container, JSON.stringify(payload));

      expect(
        await screen.findByText(
          `${tr('recipes.import.success.other', { count: 2 })} ${tr('recipes.import.skipped.one', { count: 1 })}`
        )
      ).toBeInTheDocument();
      expect(fetchCalls(fetchMock, 'POST', '/api/recipes/import')[0].body).toEqual(payload);
      await waitFor(() => expect(fetchCalls(fetchMock, 'GET', '/api/recipes')).toHaveLength(loadsBefore + 1));
    });

    it('rejects files that are not JSON without calling the API', async () => {
      const { container, fetchMock } = setup();
      await loadedTitle();
      pick(container, 'not json');
      expect(await screen.findByText(tr('recipes.import.invalidJson'))).toBeInTheDocument();
      expect(fetchCalls(fetchMock, 'POST', '/api/recipes/import')).toHaveLength(0);
    });

    it('shows the server error for rejected files', async () => {
      const { container } = setup((url) =>
        url === '/api/recipes/import' ? jsonResponse({ success: false }, 400) : undefined
      );
      await loadedTitle();
      pick(container, '{}');
      expect(await screen.findByText(tr('recipes.import.failed'))).toBeInTheDocument();
    });

    it('redirects to login when the session expired', async () => {
      const { container } = setup((url) => (url === '/api/recipes/import' ? jsonResponse({}, 401) : undefined));
      await loadedTitle();
      pick(container, '{}');
      await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=/recipes'));
    });
  });
});

describe('RecipesPage calories', () => {
  const calorieRecipes = [
    { id: 'r1', title: 'Pancakes', tags: ['sweet'], calories: 450 },
    { id: 'r2', title: 'Tomato soup', ingredients: [{ name: 'Tomato', amount: 4, unit: '' }] },
  ];

  function setupCalories(tracking: boolean, extra: Handler = () => undefined) {
    signedIn();
    const fetchMock = stubFetch((url, init) => {
      const custom = extra(url, init);
      if (custom) return custom;
      if (url === '/api/user-settings') {
        return jsonResponse({ success: true, data: { calorieTracking: tracking, dailyCalorieLimit: 2000 } });
      }
      if (url === '/api/ai-features') return jsonResponse({ success: true, data: { calorie_estimate: true } });
      if (url === '/api/recipes' && !init.method) return jsonResponse({ success: true, data: calorieRecipes });
      throw new Error(`Unexpected ${init.method ?? 'GET'} ${url}`);
    });
    renderWithProviders(<RecipesPage />);
    return { fetchMock, user: userEvent.setup() };
  }

  it('shows the calories chip and counts missing calories with AI', async () => {
    const { fetchMock, user } = setupCalories(true, (url) =>
      url === '/api/recipes/calorie-estimate'
        ? jsonResponse({
            success: true,
            data: {
              caloriesPerServing: 180,
              totalCalories: 720,
              servings: 4,
              recipe: { ...calorieRecipes[1], calories: 180 },
            },
          })
        : undefined
    );

    expect(await screen.findByText(tr('calories.kcal', { count: 450 }))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr('calories.countAria', { title: 'Pancakes' }) })).not.toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: tr('calories.countAria', { title: 'Tomato soup' }) }));

    expect(await screen.findByText(tr('calories.counted', { title: 'Tomato soup', count: 180 }))).toBeInTheDocument();
    expect(fetchCalls(fetchMock, 'POST', '/api/recipes/calorie-estimate')[0].body).toEqual({ recipeId: 'r2' });
    expect(screen.getByText(tr('calories.kcal', { count: 180 }))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr('calories.countAria', { title: 'Tomato soup' }) })).not.toBeInTheDocument();
    await waitFor(async () =>
      expect((await getLocalRecipes('u1')).find((r) => r.id === 'r2')).toMatchObject({ calories: 180 })
    );
  });

  it('explains why counting failed', async () => {
    const { user } = setupCalories(true, (url) =>
      url === '/api/recipes/calorie-estimate'
        ? jsonResponse({ success: false, code: 'missing_ingredients', error: 'No ingredients' }, 400)
        : undefined
    );

    await user.click(await screen.findByRole('button', { name: tr('calories.countAria', { title: 'Tomato soup' }) }));

    expect(await screen.findByText(tr('calories.error.missing_ingredients'))).toBeInTheDocument();
  });

  it('shows no calories or AI counting when tracking is off', async () => {
    const { fetchMock } = setupCalories(false);

    await loadedTitle();
    await waitFor(() => expect(fetchCalls(fetchMock, 'GET', '/api/user-settings')).toHaveLength(1));
    expect(screen.queryByText(tr('calories.kcal', { count: 450 }))).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr('calories.countAria', { title: 'Tomato soup' }) })).not.toBeInTheDocument();
  });
});