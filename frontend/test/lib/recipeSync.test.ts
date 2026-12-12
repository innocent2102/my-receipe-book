import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  applyServerRecipes,
  deleteLocalRecipes,
  getLocalRecipe,
  getLocalRecipes,
  getOutbox,
  resolveSyncedId,
  saveLocalRecipe,
  type LocalRecipe,
  type RecipeValues,
} from '@/lib/localDb';
import {
  OfflineError,
  RequestError,
  UnauthorizedError,
  deleteRecipes,
  flushOutbox,
  refreshRecipe,
  refreshRecipes,
  saveRecipe,
  setRecipeImage,
} from '@/lib/recipeSync';
import { fetchCalls, jsonResponse, stubFetch } from '../utils/render';

const values = (title: string): RecipeValues => ({ title, ingredients: [], instructions: ['Mix'] });
const server = (id: string, title: string, updatedAt = '2000-01-01T00:00:00.000Z'): LocalRecipe => ({
  id,
  title,
  updatedAt,
});
const ok = (data?: unknown, status = 200) => jsonResponse({ success: true, data }, status);
const ops = async () => (await getOutbox('u1')).map(({ kind, recipeId }) => ({ kind, recipeId }));

function setOnline(online: boolean) {
  vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(online);
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('recipeSync', () => {
  describe('flushOutbox', () => {
    it('creates offline recipes on the server and swaps in the server id', async () => {
      const local = await saveLocalRecipe('u1', values('Tea'));
      const fetchMock = stubFetch(() => ok(server('r9', 'Tea'), 201));

      await flushOutbox('u1');

      expect(fetchCalls(fetchMock, 'POST', '/api/recipes')[0].body).toEqual(values('Tea'));
      expect(await ops()).toEqual([]);
      expect(await getLocalRecipe('u1', 'r9')).toMatchObject({ title: 'Tea', pending: false });
      expect(await resolveSyncedId('u1', local.id)).toBe('r9');
    });

    it('sends offline edits and deletions that are newer than the server copy', async () => {
      await applyServerRecipes('u1', [server('r1', 'Soup'), server('r2', 'Cake')]);
      await saveLocalRecipe('u1', values('Better soup'), 'r1');
      await deleteLocalRecipes('u1', ['r2']);
      const fetchMock = stubFetch((url, init) => {
        if (init.method === 'PUT') return ok(server('r1', 'Better soup', new Date().toISOString()));
        if (init.method === 'DELETE') return ok();
        return ok(server(url.endsWith('r1') ? 'r1' : 'r2', 'Server copy'));
      });

      await flushOutbox('u1');

      expect(fetchCalls(fetchMock, 'PUT', '/api/recipes')).toEqual([
        { url: '/api/recipes?id=r1', body: values('Better soup') },
      ]);
      expect(fetchCalls(fetchMock, 'DELETE', '/api/recipes')[0].url).toBe('/api/recipes?id=r2');
      expect(await ops()).toEqual([]);
      expect(await getLocalRecipe('u1', 'r1')).toMatchObject({ title: 'Better soup', pending: false });
    });

    it('lets a newer server edit win over an older offline change (last write wins)', async () => {
      await applyServerRecipes('u1', [server('r1', 'Soup')]);
      await saveLocalRecipe('u1', values('Offline edit'), 'r1');
      const fetchMock = stubFetch(() => ok(server('r1', 'Edited elsewhere', '2999-01-01T00:00:00.000Z')));

      await flushOutbox('u1');

      expect(fetchCalls(fetchMock, 'PUT', '/api/recipes')).toHaveLength(0);
      expect(await ops()).toEqual([]);
      expect(await getLocalRecipe('u1', 'r1')).toMatchObject({ title: 'Edited elsewhere' });
    });

    it('drops changes to recipes the server no longer has', async () => {
      await applyServerRecipes('u1', [server('r1', 'Soup')]);
      await saveLocalRecipe('u1', values('Edit'), 'r1');
      stubFetch(() => jsonResponse({ success: false }, 404));

      await flushOutbox('u1');

      expect(await ops()).toEqual([]);
      expect(await getLocalRecipe('u1', 'r1')).toBeNull();
    });

    it.each([
      ['the network fails', () => { throw new TypeError('offline'); }],
      ['the server errors', () => jsonResponse({ success: false }, 503)],
      ['the session expired', () => jsonResponse({}, 401)],
    ])('keeps the queue when %s', async (_label, respond) => {
      const local = await saveLocalRecipe('u1', values('Tea'));
      stubFetch(respond as () => Response);

      await expect(flushOutbox('u1')).resolves.toBeUndefined();

      expect(await ops()).toEqual([{ kind: 'create', recipeId: local.id }]);
    });

    it('drops a create the server rejects so it cannot block the queue', async () => {
      const local = await saveLocalRecipe('u1', values(''));
      stubFetch(() => jsonResponse({ success: false, error: 'Title is required' }, 400));

      await flushOutbox('u1');

      expect(await ops()).toEqual([]);
      expect(await getLocalRecipe('u1', local.id)).toBeNull();
    });

    it('runs only once at a time per user', async () => {
      await saveLocalRecipe('u1', values('Tea'));
      const fetchMock = stubFetch(() => ok(server('r9', 'Tea'), 201));

      await Promise.all([flushOutbox('u1'), flushOutbox('u1')]);

      expect(fetchCalls(fetchMock, 'POST', '/api/recipes')).toHaveLength(1);
    });
  });

  describe('refreshing', () => {
    it('delivers queued changes before loading the list', async () => {
      await saveLocalRecipe('u1', values('Tea'));
      const fetchMock = stubFetch((_url, init) =>
        init.method === 'POST' ? ok(server('r9', 'Tea'), 201) : ok([server('r9', 'Tea'), server('r1', 'Soup')])
      );

      const recipes = await refreshRecipes('u1');

      expect(fetchMock.mock.calls.map(([, init]) => init?.method ?? 'GET')).toEqual(['POST', 'GET']);
      expect(recipes.map((r) => r.id).sort()).toEqual(['r1', 'r9']);
    });

    it('fails fast without a connection', async () => {
      setOnline(false);
      const fetchMock = stubFetch(() => ok([]));
      await expect(refreshRecipes('u1')).rejects.toBeInstanceOf(OfflineError);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('returns null and forgets the copy of a recipe the server no longer has', async () => {
      await applyServerRecipes('u1', [server('r1', 'Soup')]);
      stubFetch(() => jsonResponse({ success: false }, 404));

      expect(await refreshRecipe('u1', 'r1')).toBeNull();
      expect(await getLocalRecipe('u1', 'r1')).toBeNull();
    });
  });

  describe('setRecipeImage', () => {
    const full: LocalRecipe = {
      id: 'r1',
      title: 'Soup',
      description: 'Warm',
      ingredients: [{ id: 'i1', name: 'Water', amount: 1, unit: 'l' }],
      instructions: ['Boil'],
      prepTime: 5,
      servings: 2,
      tags: ['easy'],
      sourceUrl: 'https://cook.example/soup',
      updatedAt: '2000-01-01T00:00:00.000Z',
    };

    it('saves the photo while keeping every other field of the recipe', async () => {
      const fetchMock = stubFetch(() => ok({ ...full, imageUrl: 'https://img.example/soup.jpg' }));

      const result = await setRecipeImage('u1', full, 'https://img.example/soup.jpg');

      expect(result).toMatchObject({ queued: false, recipe: { imageUrl: 'https://img.example/soup.jpg' } });
      expect(fetchCalls(fetchMock, 'PUT', '/api/recipes')).toEqual([
        {
          url: '/api/recipes?id=r1',
          body: {
            title: 'Soup',
            description: 'Warm',
            ingredients: [{ name: 'Water', amount: 1, unit: 'l' }],
            instructions: ['Boil'],
            prepTime: 5,
            servings: 2,
            tags: ['easy'],
            sourceUrl: 'https://cook.example/soup',
            imageUrl: 'https://img.example/soup.jpg',
          },
        },
      ]);
    });

    it('queues the photo on the device when offline', async () => {
      await applyServerRecipes('u1', [full]);
      setOnline(false);

      const result = await setRecipeImage('u1', full, 'https://img.example/soup.jpg');

      expect(result.queued).toBe(true);
      expect(await ops()).toEqual([{ kind: 'update', recipeId: 'r1' }]);
      expect(await getLocalRecipe('u1', 'r1')).toMatchObject({
        imageUrl: 'https://img.example/soup.jpg',
        instructions: ['Boil'],
        pending: true,
      });
    });
  });
  describe('saveRecipe', () => {
    it('saves straight to the server when online', async () => {
      const fetchMock = stubFetch(() => ok(server('r1', 'Tea'), 201));

      const result = await saveRecipe('u1', values('Tea'));

      expect(result).toMatchObject({ queued: false, recipe: { id: 'r1' } });
      expect(fetchCalls(fetchMock, 'POST', '/api/recipes')).toHaveLength(1);
      expect(await getLocalRecipe('u1', 'r1')).toMatchObject({ title: 'Tea' });
    });

    it('saves on the device when offline', async () => {
      setOnline(false);
      const fetchMock = stubFetch(() => ok());

      const result = await saveRecipe('u1', values('Tea'));

      expect(result.queued).toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(await getLocalRecipes('u1')).toEqual([expect.objectContaining({ title: 'Tea', pending: true })]);
    });

    it('falls back to the device when the request cannot reach the server', async () => {
      await applyServerRecipes('u1', [server('r1', 'Soup')]);
      stubFetch(() => {
        throw new TypeError('offline');
      });

      const result = await saveRecipe('u1', values('Better soup'), 'r1');

      expect(result.queued).toBe(true);
      expect(await ops()).toEqual([{ kind: 'update', recipeId: 'r1' }]);
    });

    it('queues behind an older pending change to the same recipe', async () => {
      const local = await saveLocalRecipe('u1', values('Tea'));
      stubFetch(() => jsonResponse({ success: false }, 503));

      const result = await saveRecipe('u1', values('Green tea'), local.id);

      expect(result.queued).toBe(true);
      expect(await ops()).toEqual([{ kind: 'create', recipeId: local.id }]);
    });

    it('queues a recipe linking to one not on the server yet and sends it with the server id', async () => {
      // Steak's change is older than the recipe it links to, so it is queued first and has to wait.
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2024-01-02T00:00:00.000Z'));
      setOnline(false);
      const fries = await saveRecipe('u1', values('Fries'));
      vi.restoreAllMocks();
      vi.setSystemTime(new Date('2024-01-01T00:00:00.000Z'));
      const steak: RecipeValues = {
        ...values('Steak'),
        servedWith: [
          { recipeId: fries.recipe.id, title: 'Fries' },
          { url: 'https://example.com/sauce', title: 'Sauce' },
        ],
      };
      const fetchMock = stubFetch((_url, init) => {
        const body = JSON.parse(String(init.body)) as RecipeValues;
        return ok(server(body.title === 'Fries' ? 'r9' : 'r10', body.title), 201);
      });

      const result = await saveRecipe('u1', steak);
      vi.useRealTimers();
      expect((await getOutbox('u1')).map((op) => op.kind === 'create' && op.values.title)).toEqual(['Steak', 'Fries']);
      await flushOutbox('u1');

      expect(result.queued).toBe(true);
      const posts = fetchCalls(fetchMock, 'POST', '/api/recipes');
      expect(posts.map((call) => (call.body as RecipeValues).title)).toEqual(['Fries', 'Steak']);
      expect((posts[1].body as RecipeValues).servedWith).toEqual([
        { recipeId: 'r9', title: 'Fries' },
        { url: 'https://example.com/sauce', title: 'Sauce' },
      ]);
    });

    it('throws server rejections to the caller', async () => {
      stubFetch(() => jsonResponse({ success: false, error: 'Title is required' }, 400));
      await expect(saveRecipe('u1', values(''))).rejects.toMatchObject({
        status: 400,
        serverMessage: 'Title is required',
      });
      stubFetch(() => jsonResponse({}, 401));
      await expect(saveRecipe('u1', values('Tea'))).rejects.toBeInstanceOf(UnauthorizedError);
    });
  });

  describe('deleteRecipes', () => {
    it('deletes one recipe directly and many through the bulk endpoint', async () => {
      await applyServerRecipes('u1', [server('r1', 'A'), server('r2', 'B'), server('r3', 'C')]);
      const fetchMock = stubFetch((url) =>
        url.endsWith('bulk-delete') ? ok({ deleted: ['r2'], notFound: ['r3'] }) : ok()
      );

      expect(await deleteRecipes('u1', ['r1'])).toEqual({ deleted: ['r1'], notFound: [], queued: false });
      expect(await deleteRecipes('u1', ['r2', 'r3'])).toEqual({
        deleted: ['r2'],
        notFound: ['r3'],
        queued: false,
      });

      expect(fetchCalls(fetchMock, 'DELETE', '/api/recipes')[0].url).toBe('/api/recipes?id=r1');
      expect(fetchCalls(fetchMock, 'POST', '/api/recipes/bulk-delete')[0].body).toEqual({ ids: ['r2', 'r3'] });
      expect(await getLocalRecipes('u1')).toEqual([]);
    });

    it('uses the bulk endpoint for a single recipe when asked to', async () => {
      const fetchMock = stubFetch(() => ok({ deleted: ['r1'], notFound: [] }));
      await deleteRecipes('u1', ['r1'], { bulk: true });
      expect(fetchCalls(fetchMock, 'POST', '/api/recipes/bulk-delete')).toHaveLength(1);
    });

    it('reports a missing single recipe as a 404', async () => {
      stubFetch(() => jsonResponse({ success: false }, 404));
      const error = await deleteRecipes('u1', ['r1']).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(RequestError);
      expect(error).toMatchObject({ status: 404 });
    });

    it('deletes on the device and queues when offline or the recipe is not synced yet', async () => {
      await applyServerRecipes('u1', [server('r1', 'Soup')]);
      const local = await saveLocalRecipe('u1', values('Tea'));
      const fetchMock = stubFetch(() => jsonResponse({ success: false }, 503));

      // The unsynced recipe forces the device path even while online.
      expect(await deleteRecipes('u1', ['r1', local.id])).toEqual({
        deleted: ['r1', local.id],
        notFound: [],
        queued: true,
      });
      expect(fetchCalls(fetchMock, 'POST', '/api/recipes/bulk-delete')).toHaveLength(0);
      expect(await ops()).toEqual([{ kind: 'delete', recipeId: 'r1' }]);
    });
  });
});
