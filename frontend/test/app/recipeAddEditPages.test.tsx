import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AddRecipePage from '@/app/recipes/add/page';
import EditRecipePage from '@/app/recipes/[id]/edit/page';
import { saveImportDraft } from '@/lib/importDraft';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
import { navigation, router, sessionState, signedIn } from '../utils/nextMocks';

const catalog = () => jsonResponse({ success: true, data: [] });

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('AddRecipePage', () => {
  it('shows a spinner while the session loads', () => {
    sessionState.status = 'loading';
    stubFetch(catalog);
    renderWithProviders(<AddRecipePage />);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('redirects signed-out users to login', () => {
    stubFetch(catalog);
    const { container } = renderWithProviders(<AddRecipePage />);
    expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=/recipes/add');
    expect(container).toBeEmptyDOMElement();
  });

  it('pre-fills an imported draft and saves it with its source', async () => {
    signedIn();
    saveImportDraft({
      title: 'Imported soup',
      ingredients: [{ name: 'leek', amount: 1, unit: '' }],
      instructions: ['Boil'],
      sourceUrl: 'https://example.com/soup',
    });
    const fetchMock = stubFetch((url) =>
      url === '/api/recipes' ? jsonResponse({ success: true, data: { id: 'r1' } }, 201) : catalog()
    );
    renderWithProviders(<AddRecipePage />);

    expect(await screen.findByDisplayValue('Imported soup')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: tr('add.save') }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/recipes'));
    expect(fetchCalls(fetchMock, 'POST', '/api/recipes')[0].body).toMatchObject({
      title: 'Imported soup',
      instructions: ['Boil'],
      sourceUrl: 'https://example.com/soup',
    });
    // The draft is consumed: it does not come back on the next visit.
    expect(sessionStorage.getItem('recipe-book.importDraft')).toBeNull();
  });

  it('reports a bad import with the recipe as it was imported, not as edited', async () => {
    signedIn();
    const imported = {
      title: 'Imported soup',
      ingredients: [{ name: 'leek', amount: 1, unit: '' }],
      instructions: ['Boil'],
      sourceUrl: 'https://example.com/soup',
    };
    saveImportDraft(imported, { method: 'url', aiUsed: true });
    const fetchMock = stubFetch((url) =>
      url === '/api/import-reports' ? jsonResponse({ success: true }, 201) : catalog()
    );
    const user = userEvent.setup();
    renderWithProviders(<AddRecipePage />);

    const title = await screen.findByDisplayValue('Imported soup');
    await user.clear(title);
    await user.type(title, 'Fixed soup');
    await user.click(screen.getByRole('button', { name: tr('importReport.button') }));
    await user.type(screen.getByRole('textbox', { name: tr('importReport.commentLabel') }), 'No salt');
    await user.click(screen.getByRole('button', { name: tr('importReport.send') }));

    expect(await screen.findByText(tr('importReport.thanks'))).toBeInTheDocument();
    expect(fetchCalls(fetchMock, 'POST', '/api/import-reports')[0].body).toEqual({
      method: 'url',
      sourceUrl: 'https://example.com/soup',
      aiUsed: true,
      draft: imported,
      comment: 'No salt',
    });
  });

  it('asks to fill in what a video did not say and saves the channel as the source', async () => {
    signedIn();
    saveImportDraft(
      {
        title: 'Shakshuka',
        ingredients: [{ name: 'eggs', amount: 4, unit: '' }],
        instructions: ['Poach the eggs'],
        sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        sourceName: 'Cook With Ana',
      },
      { method: 'url', aiUsed: true, missing: ['time', 'servings'] }
    );
    const fetchMock = stubFetch((url) =>
      url === '/api/recipes'
        ? jsonResponse({ success: true, data: { id: 'r1' } }, 201)
        : url === '/api/user-settings'
          ? jsonResponse({ success: true, data: { calorieTracking: true, dailyCalorieLimit: 2000 } })
          : catalog()
    );
    renderWithProviders(<AddRecipePage />);

    const fields = `${tr('importMissing.time')}, ${tr('importMissing.servings')}`;
    expect(await screen.findByText(tr('add.importMissing', { fields }))).toBeInTheDocument();
    expect(await screen.findByText(tr('add.importCaloriesHint'))).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: tr('add.save') }));
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/recipes'));
    expect(fetchCalls(fetchMock, 'POST', '/api/recipes')[0].body).toMatchObject({
      sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      sourceName: 'Cook With Ana',
    });
  });

  it('does not offer an import report for a recipe typed by hand', async () => {
    signedIn();
    stubFetch(catalog);
    renderWithProviders(<AddRecipePage />);
    await screen.findByRole('textbox', { name: /^Recipe Title/ });
    expect(screen.queryByRole('button', { name: tr('importReport.button') })).toBeNull();
  });

  it('surfaces the server error and sends expired sessions to login', async () => {
    signedIn();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let status = 500;
    stubFetch((url) =>
      url === '/api/recipes' ? jsonResponse({ success: false }, status) : catalog()
    );
    const user = userEvent.setup();
    renderWithProviders(<AddRecipePage />);

    await user.type(screen.getByRole('textbox', { name: /^Recipe Title/ }), 'Tea');
    await user.click(screen.getByRole('button', { name: tr('add.save') }));
    expect(await screen.findByRole('alert')).toHaveTextContent(tr('add.saveFailedStatus', { status: 500 }));

    status = 401;
    await user.click(screen.getByRole('button', { name: tr('add.save') }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=/recipes/add'));
  });

  it('closes with the back navigation', async () => {
    signedIn();
    stubFetch(catalog);
    renderWithProviders(<AddRecipePage />);
    await userEvent.click(screen.getByRole('button', { name: tr('common.close') }));
    await userEvent.click(screen.getByRole('button', { name: tr('common.cancel') }));
    await userEvent.click(screen.getByRole('button', { name: tr('nav.back') }));
    expect(router.back).toHaveBeenCalledTimes(3);
  });
});

describe('EditRecipePage', () => {
  const recipe = {
    id: 'r 1',
    title: 'Pancakes',
    ingredients: [{ id: 'i1', name: 'flour', amount: 200, unit: 'g' }],
    instructions: ['Mix'],
    servings: 2,
  };

  function setup(handler: (url: string, init: RequestInit) => Response) {
    signedIn();
    navigation.params = { id: 'r 1' };
    const fetchMock = stubFetch((url, init) =>
      url.startsWith('/api/recipes') ? handler(url, init) : catalog()
    );
    renderWithProviders(<EditRecipePage />);
    return fetchMock;
  }

  it('loads the recipe into the form and saves changes', async () => {
    const fetchMock = setup((_url, init) =>
      init.method === 'PUT' ? jsonResponse({ success: true }) : jsonResponse({ success: true, data: recipe })
    );

    expect(await screen.findByDisplayValue('Pancakes')).toBeInTheDocument();
    expect(fetchCalls(fetchMock, 'GET', '/api/recipes')[0].url).toBe('/api/recipes?id=r%201');
    expect(screen.getByDisplayValue('flour')).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: tr('edit.save') }));

    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/recipes/r%201'));
    expect(router.refresh).toHaveBeenCalled();
    const [put] = fetchCalls(fetchMock, 'PUT', '/api/recipes');
    expect(put.url).toBe('/api/recipes?id=r%201');
    expect(put.body).toMatchObject({
      title: 'Pancakes',
      ingredients: [{ name: 'flour', amount: 200, unit: 'g' }],
      servings: 2,
    });
  });

  it('keeps where the recipe was imported from when saving edits', async () => {
    const imported = { ...recipe, sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', sourceName: 'Cook With Ana' };
    const fetchMock = setup((_url, init) =>
      init.method === 'PUT' ? jsonResponse({ success: true }) : jsonResponse({ success: true, data: imported })
    );

    await screen.findByDisplayValue('Pancakes');
    await userEvent.click(screen.getByRole('button', { name: tr('edit.save') }));

    await waitFor(() => expect(router.push).toHaveBeenCalled());
    expect(fetchCalls(fetchMock, 'PUT', '/api/recipes')[0].body).toMatchObject({
      sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      sourceName: 'Cook With Ana',
    });
  });

  describe('importing again', () => {
    const saved = {
      ...recipe,
      description: 'Broken import',
      tags: ['mine'],
      rating: 4,
      notes: 'Kids love it',
      imageUrl: 'https://example.com/old.jpg',
      calories: 300,
      sourceUrl: 'https://example.com/pancakes',
      sourceName: 'example.com',
    };
    const draft = {
      title: 'Fluffy pancakes',
      description: 'The real recipe',
      ingredients: [
        { name: 'flour', amount: 250, unit: 'g' },
        { name: 'milk', amount: 300, unit: 'ml' },
      ],
      instructions: ['Whisk', 'Fry for 2 minutes'],
      tags: ['Breakfast', 'MINE'],
      sourceUrl: 'https://example.com/pancakes',
      sourceName: 'Example Kitchen',
    };

    function reimportSetup(fromUrl: (init: RequestInit) => Response) {
      return setup((url, init) => {
        if (url === '/api/recipes/from-url') return fromUrl(init);
        return init.method === 'PUT' ? jsonResponse({ success: true }) : jsonResponse({ success: true, data: saved });
      });
    }

    it('replaces the content with a fresh import but keeps what the user added', async () => {
      const user = userEvent.setup();
      const fetchMock = reimportSetup(() =>
        jsonResponse({ success: true, data: draft, meta: { method: 'json-ld', aiUsed: false, missing: ['servings'] } })
      );
      await screen.findByDisplayValue('Pancakes');

      await user.click(screen.getByRole('button', { name: tr('edit.reimport') }));
      const dialog = await screen.findByRole('dialog', { name: tr('urlImport.reimportTitle') });
      // The source is filled in but not fetched until the user asks.
      expect(within(dialog).getByRole('textbox', { name: tr('urlImport.urlLabel') })).toHaveValue('https://example.com/pancakes');
      expect(fetchCalls(fetchMock, 'POST', '/api/recipes/from-url')).toHaveLength(0);

      await user.click(within(dialog).getByRole('button', { name: tr('urlImport.fetch') }));
      await user.click(await within(dialog).findByRole('button', { name: tr('urlImport.replace') }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(await screen.findByDisplayValue('Fluffy pancakes')).toBeInTheDocument();
      expect(screen.getByDisplayValue('milk')).toBeInTheDocument();
      expect(screen.getByText(tr('edit.reimported'))).toBeInTheDocument();
      expect(screen.getByText(tr('add.importMissing', { fields: tr('importMissing.servings') }))).toBeInTheDocument();
      // Leaving the edit page without saving keeps the recipe as it was.
      expect(fetchCalls(fetchMock, 'PUT', '/api/recipes')).toHaveLength(0);

      await user.click(screen.getByRole('button', { name: tr('edit.save') }));
      await waitFor(() => expect(router.push).toHaveBeenCalledWith('/recipes/r%201'));
      const body = fetchCalls(fetchMock, 'PUT', '/api/recipes')[0].body as Record<string, unknown>;
      expect(body).toMatchObject({
        title: 'Fluffy pancakes',
        description: 'The real recipe',
        ingredients: [
          { name: 'flour', amount: 250, unit: 'g' },
          { name: 'milk', amount: 300, unit: 'ml' },
        ],
        instructions: ['Whisk', 'Fry for 2 minutes'],
        timers: [{ step: 1, seconds: 120, text: '2 minutes' }],
        tags: ['mine', 'Breakfast'],
        rating: 4,
        notes: 'Kids love it',
        imageUrl: 'https://example.com/old.jpg',
        sourceUrl: 'https://example.com/pancakes',
        sourceName: 'Example Kitchen',
      });
      // The old calories belonged to the old ingredients.
      expect(body.calories).toBeUndefined();
      expect(body.servings).toBeUndefined();
    });

    it('leaves the form untouched when the import fails again', async () => {
      const user = userEvent.setup();
      const fetchMock = reimportSetup(() => jsonResponse({ success: false, code: 'no_recipe_found' }, 422));
      await screen.findByDisplayValue('Pancakes');

      await user.click(screen.getByRole('button', { name: tr('edit.reimport') }));
      const dialog = await screen.findByRole('dialog', { name: tr('urlImport.reimportTitle') });
      await user.click(within(dialog).getByRole('button', { name: tr('urlImport.fetch') }));
      expect(await within(dialog).findByText(tr('urlImport.error.no_recipe_found'))).toBeInTheDocument();
      await user.click(within(dialog).getByRole('button', { name: tr('common.cancel') }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(screen.getByDisplayValue('Pancakes')).toBeInTheDocument();
      expect(screen.getByDisplayValue('Broken import')).toBeInTheDocument();
      expect(screen.queryByText(tr('edit.reimported'))).toBeNull();
      expect(fetchCalls(fetchMock, 'PUT', '/api/recipes')).toHaveLength(0);
    });

    it('does not call the recipe being edited a duplicate of its own video', async () => {
      const user = userEvent.setup();
      reimportSetup(() =>
        jsonResponse({
          success: true,
          data: draft,
          meta: {
            source: 'youtube',
            method: 'youtube-description',
            aiUsed: false,
            video: { title: 'Pancakes', channelTitle: 'Ana' },
            duplicate: { id: 'r 1', title: 'Pancakes' },
          },
        })
      );
      await screen.findByDisplayValue('Pancakes');
      await user.click(screen.getByRole('button', { name: tr('edit.reimport') }));
      const dialog = await screen.findByRole('dialog', { name: tr('urlImport.reimportTitle') });
      await user.click(within(dialog).getByRole('button', { name: tr('urlImport.fetch') }));

      expect(await within(dialog).findByRole('button', { name: tr('urlImport.replace') })).toBeInTheDocument();
      expect(within(dialog).queryByText(tr('urlImport.duplicate', { title: 'Pancakes' }), { exact: false })).toBeNull();
    });
  });
  it('shows the not-found message', async () => {
    setup(() => jsonResponse({ success: false }, 404));
    expect(await screen.findByText(tr('detail.notFound'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr('edit.save') })).not.toBeInTheDocument();
  });

  it('shows the backend error message', async () => {
    setup(() => jsonResponse({ success: false, error: 'Database down' }, 500));
    expect(await screen.findByText('Database down')).toBeInTheDocument();
  });

  it('redirects to login when the session expired', async () => {
    setup(() => jsonResponse({}, 401));
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=%2Frecipes%2Fr%25201%2Fedit')
    );
  });

  it('reports a failed save and can be cancelled', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    setup((_url, init) =>
      init.method === 'PUT' ? jsonResponse({}, 400) : jsonResponse({ success: true, data: recipe })
    );
    await screen.findByDisplayValue('Pancakes');
    await userEvent.click(screen.getByRole('button', { name: tr('edit.save') }));
    expect(await screen.findByText(tr('edit.saveFailedStatus', { status: 400 }))).toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: tr('common.cancel') }));
    expect(router.push).toHaveBeenCalledWith('/recipes/r%201');
  });

  it('redirects signed-out users without loading', () => {
    navigation.params = { id: 'r1' };
    const fetchMock = stubFetch(catalog);
    renderWithProviders(<EditRecipePage />);
    expect(router.replace).toHaveBeenCalledWith('/login?callbackUrl=%2Frecipes%2Fr1%2Fedit');
    expect(fetchCalls(fetchMock, 'GET', '/api/recipes')).toHaveLength(0);
  });
});
