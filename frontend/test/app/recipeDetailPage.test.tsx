import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import RecipeDetailPage from '@/app/recipes/[id]/page';
import { downloadRecipeExport } from '@/lib/recipeExport';
import { downloadRecipePdf } from '@/lib/recipePdf';
import { applyServerRecipe, getLocalRecipe } from '@/lib/localDb';
import { isoDate } from '@/lib/week';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
import { navigation, router, signedIn } from '../utils/nextMocks';

vi.mock('@/lib/recipeExport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/recipeExport')>()),
  downloadRecipeExport: vi.fn(),
}));
vi.mock('@/lib/recipePdf', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/recipePdf')>()),
  downloadRecipePdf: vi.fn(),
}));

const recipe = {
  id: 'r1',
  title: 'Pancakes',
  ingredients: [
    { id: 'i1', name: 'Flour', amount: 200, unit: 'g' },
    { id: 'i2', name: '  ', amount: 0, unit: '' },
  ],
  instructions: ['Mix', 'Fry'],
};

type Handler = (url: string, init: RequestInit) => Response;

const okRecipe = () => jsonResponse({ success: true, data: recipe });
const grocery = () => jsonResponse({ success: true, data: { id: 'l', items: [] } });

function setOnline(online: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
}

function setup(handler: Handler = okRecipe, { authenticated = true } = {}) {
  if (authenticated) signedIn();
  navigation.params = { id: 'r1' };
  const fetchMock = stubFetch((url, init) => {
    if (url.startsWith('/api/grocery')) return grocery();
    if (url.startsWith('/api/meal-plans')) return jsonResponse({ success: true }, 201);
    return handler(url, init);
  });
  renderWithProviders(<RecipeDetailPage />);
  return { fetchMock, user: userEvent.setup() };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.mocked(downloadRecipeExport).mockReset();
});

describe('RecipeDetailPage', () => {
  it('adds a photo to a recipe without one from a pasted link', async () => {
    const withPhoto = { ...recipe, imageUrl: 'https://img.example/pancakes.jpg' };
    const { fetchMock, user } = setup((url, init) =>
      init.method === 'PUT' ? jsonResponse({ success: true, data: withPhoto }) : okRecipe()
    );

    await user.click(await screen.findByRole('button', { name: tr('imageSearch.addPhoto') }));
    await user.type(screen.getByLabelText(tr('imageSearch.linkLabel')), withPhoto.imageUrl);
    await user.click(screen.getByRole('button', { name: tr('imageSearch.save') }));

    expect(await screen.findByRole('img', { name: 'Pancakes' })).toHaveAttribute('src', withPhoto.imageUrl);
    expect(fetchCalls(fetchMock, 'PUT', '/api/recipes')).toEqual([
      {
        url: '/api/recipes?id=r1',
        body: {
          title: 'Pancakes',
          ingredients: [
            { name: 'Flour', amount: 200, unit: 'g' },
            { name: '  ', amount: 0, unit: '' },
          ],
          instructions: ['Mix', 'Fry'],
          imageUrl: withPhoto.imageUrl,
        },
      },
    ]);
    expect(screen.queryByRole('button', { name: tr('imageSearch.addPhoto') })).toBeNull();
  });

  it('loads the recipe and caches it for offline use', async () => {
    const { fetchMock } = setup();
    expect(await screen.findByRole('heading', { name: 'Pancakes' })).toBeInTheDocument();
    expect(fetchCalls(fetchMock, 'GET', '/api/recipes')[0].url).toBe('/api/recipes?id=r1');
    await waitFor(async () => expect(await getLocalRecipe('u1', 'r1')).toMatchObject(recipe));
  });

  it.each([
    ['404', () => jsonResponse({}, 404), tr('detail.notFound')],
    ['backend errors', () => jsonResponse({ success: false, error: 'Kaboom' }, 500), 'Kaboom'],
    ['network failures', () => { throw new TypeError('offline'); }, 'offline'],
  ])('shows an error for %s when nothing is cached', async (_label, handler, message) => {
    setup(handler as Handler);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: tr('recipes.moreActions') })).toBeDisabled();
  });

  it('falls back to the cached copy when loading fails', async () => {
    await applyServerRecipe('u1', recipe);
    setup(() => jsonResponse({}, 503));
    expect(await screen.findByRole('heading', { name: 'Pancakes' })).toBeInTheDocument();
    expect(screen.getByText(tr('offline.cachedRecipes'))).toBeInTheDocument();
  });

  it('redirects to login when the session expired', async () => {
    setup(() => jsonResponse({}, 401));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=%2Frecipes%2Fr1'));
  });

  it('redirects signed-out users while online', () => {
    setup(okRecipe, { authenticated: false });
    expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=%2Frecipes%2Fr1');
  });

  it('shows the cached copy to signed-out users while offline', async () => {
    setOnline(false);
    window.localStorage.setItem('recipe-book.lastUserId', 'u1');
    await applyServerRecipe('u1', recipe);
    const { fetchMock } = setup(okRecipe, { authenticated: false });
    expect(await screen.findByRole('heading', { name: 'Pancakes' })).toBeInTheDocument();
    expect(screen.getByText(tr('offline.label'))).toBeInTheDocument();
    expect(screen.getByRole('button', { name: tr('share.action') })).toBeDisabled();
    expect(screen.getByRole('button', { name: tr('detail.planMeal') })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('opens the editor from the Edit button in the header', async () => {
    const { user } = setup();
    await screen.findByRole('heading', { name: 'Pancakes' });
    await user.click(screen.getByRole('button', { name: tr('common.edit') }));
    expect(router.push).toHaveBeenCalledWith('/recipes/r1/edit');

    await user.click(screen.getByRole('button', { name: tr('recipes.moreActions') }));
    expect(screen.queryByRole('menuitem', { name: tr('common.edit') })).not.toBeInTheDocument();
  });

  describe('⋮ menu', () => {
    it('exports the recipe as a file named after it', async () => {
      const { user } = setup();
      await screen.findByRole('heading', { name: 'Pancakes' });
      await user.click(screen.getByRole('button', { name: tr('recipes.moreActions') }));
      await user.click(screen.getByRole('menuitem', { name: tr('common.export') }));
      expect(downloadRecipeExport).toHaveBeenCalledWith([expect.objectContaining(recipe)], 'pancakes');
      await waitFor(() => expect(screen.queryByRole('menu')).not.toBeInTheDocument());
    });

    it('downloads the recipe as a PDF in the current language and measurement units', async () => {
      window.localStorage.setItem('recipe-book.measurementSystem', 'us');
      vi.mocked(downloadRecipePdf).mockResolvedValue();
      const { user } = setup();
      await screen.findByRole('heading', { name: 'Pancakes' });
      await user.click(screen.getByRole('button', { name: tr('recipes.moreActions') }));
      await user.click(screen.getByRole('menuitem', { name: tr('detail.downloadPdf') }));
      expect(downloadRecipePdf).toHaveBeenCalledWith(expect.objectContaining(recipe), expect.any(Function), 'en', 'us');
      expect(screen.queryByText(tr('detail.pdfError'))).toBeNull();
    });

    it('says so when the PDF cannot be created', async () => {
      vi.mocked(downloadRecipePdf).mockRejectedValue(new Error('font missing'));
      const { user } = setup();
      await screen.findByRole('heading', { name: 'Pancakes' });
      await user.click(screen.getByRole('button', { name: tr('recipes.moreActions') }));
      await user.click(screen.getByRole('menuitem', { name: tr('detail.downloadPdf') }));
      expect(await screen.findByText(tr('detail.pdfError'))).toBeInTheDocument();
    });

    it('prints a text-only copy of the recipe', async () => {
      const print = vi.fn();
      vi.stubGlobal('print', print);
      const { user } = setup();
      await screen.findByRole('heading', { name: 'Pancakes' });
      await user.click(screen.getByRole('button', { name: tr('recipes.moreActions') }));
      await user.click(screen.getByRole('menuitem', { name: tr('detail.print') }));
      expect(print).toHaveBeenCalledTimes(1);

      const copy = screen.getByTestId('recipe-print');
      expect(copy.parentElement).toBe(document.body);
      expect(copy.querySelector('h1')).toHaveTextContent('Pancakes');
      expect([...copy.querySelectorAll('ul li')].map((li) => li.textContent)).toEqual(['200 g Flour']);
      expect([...copy.querySelectorAll('ol li')].map((li) => li.textContent)).toEqual(['Mix', 'Fry']);
      expect(copy.querySelector('img, iframe, button')).toBeNull();
    });

    it('allows editing the saved copy while offline', async () => {
      setOnline(false);
      await applyServerRecipe('u1', recipe);
      const { user } = setup(() => {
        throw new TypeError('offline');
      });
      await screen.findByRole('heading', { name: 'Pancakes' });
      await user.click(screen.getByRole('button', { name: tr('common.edit') }));
      expect(router.push).toHaveBeenCalledWith('/recipes/r1/edit');
    });
  });

  it('adds the named ingredients to the shopping list', async () => {
    const { fetchMock, user } = setup();
    await user.click(await screen.findByRole('button', { name: tr('detail.toShoppingList') }));

    const dialog = await screen.findByRole('dialog');
    // The blank ingredient row is not offered.
    expect(within(dialog).getAllByRole('checkbox')).toHaveLength(1);
    await user.click(within(dialog).getByRole('button', { name: tr('common.add') }));

    expect(await screen.findByText(tr('grocery.added.one', { count: 1 }))).toBeInTheDocument();
    const [post] = fetchCalls(fetchMock, 'POST', '/api/grocery');
    expect(post.body).toEqual({ items: [{ name: 'Flour', amount: 200, unit: 'g', recipeId: 'r1' }] });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: tr('grocery.viewList') }));
    expect(router.push).toHaveBeenCalledWith('/grocery');
  });

  it('disables the shopping list action without ingredients', async () => {
    setup(() => jsonResponse({ success: true, data: { ...recipe, ingredients: [] } }));
    expect(await screen.findByRole('button', { name: tr('detail.toShoppingList') })).toBeDisabled();
  });

  it('plans the meal for today and links to the planner', async () => {
    const { fetchMock, user } = setup();
    await user.click(await screen.findByRole('button', { name: tr('detail.planMeal') }));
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

  it('opens the share dialog', async () => {
    const { user } = setup((url) =>
      url.startsWith('/api/share') ? jsonResponse({ success: true, data: null }) : okRecipe()
    );
    await screen.findByRole('heading', { name: 'Pancakes' });
    await user.click(screen.getByRole('button', { name: tr('share.action') }));
    expect(await screen.findByRole('dialog', { name: tr('share.title') })).toBeInTheDocument();
  });
});
