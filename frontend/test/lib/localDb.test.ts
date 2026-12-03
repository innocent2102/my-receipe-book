import { describe, expect, it, vi } from 'vitest';
import {
  applyServerRecipe,
  applyServerRecipes,
  completeCreate,
  completeOp,
  countPending,
  deleteLocalRecipes,
  forgetLocalRecipe,
  getLocalRecipe,
  getLocalRecipes,
  getOutbox,
  hasLocalRecipes,
  readLocal,
  resolveSyncedId,
  saveLocalRecipe,
  subscribeLocalChanges,
  syncedRecipeId,
  writeLocal,
  type LocalRecipe,
  type OutboxOp,
  type RecipeValues,
} from '@/lib/localDb';

const values = (title: string): RecipeValues => ({
  title,
  ingredients: [{ name: 'Flour', amount: 200, unit: 'g' }],
  instructions: ['Mix'],
});

const server = (id: string, title: string, updatedAt = '2024-01-01T00:00:00.000Z'): LocalRecipe => ({
  id,
  title,
  updatedAt,
});

const ops = async (userId = 'u1') =>
  (await getOutbox(userId)).map(({ kind, recipeId }) => ({ kind, recipeId }));

describe('localDb', () => {
  it('keeps each user in a separate database', async () => {
    await applyServerRecipes('u1', [server('r1', 'Mine')]);
    await writeLocal('u1', 'planner.week', ['r1']);

    expect(await getLocalRecipes('u2')).toEqual([]);
    expect(await readLocal('u2', 'planner.week')).toBeNull();
    expect(await hasLocalRecipes('u2')).toBe(false);
    expect(await hasLocalRecipes('u1')).toBe(true);
  });

  it('notifies subscribers of changes until they unsubscribe', async () => {
    const listener = vi.fn();
    const unsubscribe = subscribeLocalChanges(listener);
    await applyServerRecipes('u1', [
      server('old', 'Old', '2024-01-01T00:00:00.000Z'),
      server('new', 'New', '2024-02-01T00:00:00.000Z'),
    ]);
    unsubscribe();
    await applyServerRecipes('u1', []);

    expect(listener).toHaveBeenCalledTimes(1);
    // An empty list that came from the server still counts as "synced".
    expect(await hasLocalRecipes('u1')).toBe(true);
  });

  it('returns recipes ordered by their last update', async () => {
    await applyServerRecipes('u1', [
      server('old', 'Old', '2024-01-01T00:00:00.000Z'),
      server('new', 'New', '2024-02-01T00:00:00.000Z'),
    ]);
    expect((await getLocalRecipes('u1')).map((r) => r.id)).toEqual(['new', 'old']);
  });

  describe('saving offline', () => {
    it('creates a recipe with a local id and queues the create', async () => {
      const recipe = await saveLocalRecipe('u1', values('Tea'));

      expect(recipe.id).toMatch(/^local-/);
      expect(recipe).toMatchObject({ title: 'Tea', pending: true });
      expect(recipe.ingredients).toEqual([
        { id: `${recipe.id}-ingredient-0`, name: 'Flour', amount: 200, unit: 'g' },
      ]);
      expect(syncedRecipeId(recipe.id)).toBeUndefined();
      expect(await ops()).toEqual([{ kind: 'create', recipeId: recipe.id }]);
    });

    it('keeps a single op per recipe: an edited offline recipe is still a create', async () => {
      const created = await saveLocalRecipe('u1', values('Tea'));
      await saveLocalRecipe('u1', values('Green tea'), created.id);

      expect(await ops()).toEqual([{ kind: 'create', recipeId: created.id }]);
      const [op] = await getOutbox('u1');
      expect(op.kind === 'create' && op.values.title).toBe('Green tea');
      expect(await countPending('u1')).toBe(1);
    });

    it('queues an update for a synced recipe and keeps its creation date', async () => {
      await applyServerRecipes('u1', [{ ...server('r1', 'Soup'), createdAt: '2023-01-01T00:00:00.000Z' }]);
      await saveLocalRecipe('u1', values('Better soup'), 'r1');

      expect(await ops()).toEqual([{ kind: 'update', recipeId: 'r1' }]);
      expect(await getLocalRecipe('u1', 'r1')).toMatchObject({
        title: 'Better soup',
        createdAt: '2023-01-01T00:00:00.000Z',
        pending: true,
      });
    });
  });

  describe('deleting offline', () => {
    it('queues deletions of synced recipes but just forgets unsynced ones', async () => {
      await applyServerRecipes('u1', [server('r1', 'Soup')]);
      const local = await saveLocalRecipe('u1', values('Tea'));

      await deleteLocalRecipes('u1', ['r1', local.id]);

      expect(await getLocalRecipes('u1')).toEqual([]);
      expect(await ops()).toEqual([{ kind: 'delete', recipeId: 'r1' }]);
    });
  });

  describe('merging the server list', () => {
    it('keeps recipes with unsynced changes and hides ones deleted on the device', async () => {
      await applyServerRecipes('u1', [server('r1', 'Soup'), server('r2', 'Cake'), server('r3', 'Tea')]);
      await saveLocalRecipe('u1', values('Soup (edited offline)'), 'r1');
      await deleteLocalRecipes('u1', ['r2']);
      const created = await saveLocalRecipe('u1', values('New'));

      const merged = await applyServerRecipes('u1', [
        server('r1', 'Soup (server)'),
        server('r2', 'Cake'),
        server('r3', 'Tea (server)'),
      ]);

      const byId = Object.fromEntries(merged.map((r) => [r.id, r]));
      expect(Object.keys(byId).sort()).toEqual([created.id, 'r1', 'r3'].sort());
      expect(byId.r1).toMatchObject({ title: 'Soup (edited offline)', pending: true });
      expect(byId.r3).toMatchObject({ title: 'Tea (server)', pending: false });
    });

    it('does not overwrite a recipe with a pending change with the server copy', async () => {
      await applyServerRecipes('u1', [server('r1', 'Soup')]);
      await saveLocalRecipe('u1', values('Mine'), 'r1');

      expect(await applyServerRecipe('u1', server('r1', 'Theirs'))).toMatchObject({ title: 'Mine' });
      await forgetLocalRecipe('u1', 'r1');
      expect(await getLocalRecipe('u1', 'r1')).toMatchObject({ title: 'Mine' });
    });

    it('forgets recipes the server no longer has', async () => {
      await applyServerRecipe('u1', server('r1', 'Soup'));
      await forgetLocalRecipe('u1', 'r1');
      expect(await getLocalRecipe('u1', 'r1')).toBeNull();
    });
  });

  describe('completing synced changes', () => {
    it('removes an op only when it was not changed again meanwhile', async () => {
      await applyServerRecipes('u1', [server('r1', 'Soup')]);
      await saveLocalRecipe('u1', values('First'), 'r1');
      const [sent] = await getOutbox('u1');

      await completeOp('u1', { ...sent, editedAt: '1999-01-01T00:00:00.000Z' } as OutboxOp);
      expect(await countPending('u1')).toBe(1);
      await completeOp('u1', sent);
      expect(await countPending('u1')).toBe(0);
    });

    it('swaps a created recipe for the server copy and remembers the new id', async () => {
      const local = await saveLocalRecipe('u1', values('Tea'));
      const [op] = await getOutbox('u1');

      await completeCreate('u1', op as Extract<OutboxOp, { kind: 'create' }>, server('r9', 'Tea'));

      expect(await getLocalRecipe('u1', local.id)).toBeNull();
      expect(await getLocalRecipe('u1', 'r9')).toMatchObject({ title: 'Tea', pending: false });
      expect(await resolveSyncedId('u1', local.id)).toBe('r9');
      expect(await countPending('u1')).toBe(0);
    });

    it('carries an edit made during the create over to the server id', async () => {
      const local = await saveLocalRecipe('u1', values('Tea'));
      const [op] = await getOutbox('u1');
      await new Promise((resolve) => setTimeout(resolve, 2));
      await saveLocalRecipe('u1', values('Green tea'), local.id);

      await completeCreate('u1', op as Extract<OutboxOp, { kind: 'create' }>, server('r9', 'Tea'));

      expect(await ops()).toEqual([{ kind: 'update', recipeId: 'r9' }]);
      expect(await getLocalRecipe('u1', 'r9')).toMatchObject({ title: 'Green tea', pending: true });
    });

    it('queues a delete when the recipe was deleted during the create', async () => {
      const local = await saveLocalRecipe('u1', values('Tea'));
      const [op] = await getOutbox('u1');
      await deleteLocalRecipes('u1', [local.id]);

      await completeCreate('u1', op as Extract<OutboxOp, { kind: 'create' }>, server('r9', 'Tea'));

      expect(await ops()).toEqual([{ kind: 'delete', recipeId: 'r9' }]);
      expect(await getLocalRecipes('u1')).toEqual([]);
    });
  });
});
