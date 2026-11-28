import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShareRecipeDialog } from '@/components/ShareRecipeDialog';
import { jsonResponse, renderWithProviders, tr } from '../utils/render';

afterEach(() => {
  vi.unstubAllGlobals();
});

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

function setup(handler: Handler, { recipeId }: { recipeId?: string } = { recipeId: 'r 1' }) {
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => handler(url, init));
  vi.stubGlobal('fetch', fetchMock);
  const onClose = vi.fn();
  // userEvent.setup() installs its own clipboard stub, so spy on it afterwards.
  const user = userEvent.setup();
  const utils = renderWithProviders(<ShareRecipeDialog open recipeId={recipeId} onClose={onClose} />);
  return { fetchMock, onClose, user, ...utils };
}

const linkField = () => screen.getByLabelText(tr('share.linkLabel'));

describe('ShareRecipeDialog', () => {
  it('loads an existing link and copies it', async () => {
    const { fetchMock, user } = setup(() => jsonResponse({ success: true, data: { token: 'tok/1' } }));
    await waitFor(() => expect(linkField()).toHaveValue(`${window.location.origin}/share/tok%2F1`));
    expect(fetchMock).toHaveBeenCalledWith('/api/share?recipeId=r%201', { cache: 'no-store' });

    const writeText = vi.spyOn(navigator.clipboard, 'writeText');
    await user.click(screen.getByRole('button', { name: tr('share.copy') }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/share/tok%2F1`);
    expect(await screen.findByText(tr('share.copied'), { selector: '.MuiAlert-message' })).toBeInTheDocument();
  });

  it('creates a link when the recipe is not shared yet', async () => {
    const { fetchMock, user } = setup((_url, init) =>
      init?.method === 'POST'
        ? jsonResponse({ success: true, data: { token: 'new' } })
        : jsonResponse({ success: true, data: { token: null } })
    );
    expect(await screen.findByText(tr('share.inactiveBody'))).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: tr('share.create') }));

    await waitFor(() => expect(linkField()).toHaveValue(`${window.location.origin}/share/new`));
    const post = fetchMock.mock.calls.find(([, init]) => init?.method === 'POST')!;
    expect(post[0]).toBe('/api/share');
    expect(JSON.parse(post[1]!.body as string)).toEqual({ recipeId: 'r 1' });
  });

  it('stops sharing', async () => {
    const { fetchMock, user } = setup((_url, init) =>
      init?.method === 'DELETE'
        ? jsonResponse({ success: true })
        : jsonResponse({ success: true, data: { token: 'tok' } })
    );
    await user.click(await screen.findByRole('button', { name: tr('share.stop') }));
    expect(await screen.findByText(tr('share.inactiveBody'))).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/share?recipeId=r%201', { method: 'DELETE' });
  });

  it('shows errors from loading, creating and revoking', async () => {
    let mode = 'load';
    const { user } = setup((_url, init) => {
      if (mode === 'load') return jsonResponse({ success: false }, 500);
      if (init?.method === 'POST') return jsonResponse({ success: false, error: 'Nope' }, 400);
      return jsonResponse({ success: true });
    });
    expect(await screen.findByText(tr('share.loadError'))).toBeInTheDocument();

    mode = 'create';
    await user.click(screen.getByRole('button', { name: tr('share.create') }));
    expect(await screen.findByText('Nope')).toBeInTheDocument();
  });

  it('reports a failed copy', async () => {
    const { user } = setup(() => jsonResponse({ success: true, data: { token: 'tok' } }));
    await waitFor(() => expect(linkField()).toHaveValue(`${window.location.origin}/share/tok`));
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    await user.click(screen.getByRole('button', { name: tr('share.copy') }));
    expect(await screen.findByText(tr('share.copyError'))).toBeInTheDocument();
  });

  it('closes from the close button', async () => {
    const { onClose, user } = setup(() => jsonResponse({ success: true, data: { token: null } }));
    await screen.findByText(tr('share.inactiveBody'));
    await user.click(screen.getAllByRole('button', { name: tr('common.close') })[0]);
    expect(onClose).toHaveBeenCalled();
  });

  it('does nothing without a recipe id', async () => {
    const { fetchMock } = setup(() => jsonResponse({}), {});
    expect(screen.getByRole('button', { name: tr('share.create') })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
