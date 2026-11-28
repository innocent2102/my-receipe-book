import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import SharedRecipePage from '@/app/share/[token]/page';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
import { navigation, router, sessionState, signedIn } from '../utils/nextMocks';

const recipe = { id: 'r1', title: 'Shared pie', ingredients: [{ id: 'i', name: 'apple', amount: 3, unit: '' }] };

function setup(
  handler: (url: string, init: RequestInit) => Response,
  { authenticated = true }: { authenticated?: boolean } = {}
) {
  if (authenticated) signedIn();
  navigation.params = { token: 'tok/1' };
  const fetchMock = stubFetch(handler);
  renderWithProviders(<SharedRecipePage />);
  return { fetchMock, user: userEvent.setup() };
}

const loaded = () => jsonResponse({ success: true, data: { recipe } });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('SharedRecipePage', () => {
  it('shows the shared recipe', async () => {
    const { fetchMock } = setup(loaded);
    expect(await screen.findByText('Shared pie')).toBeInTheDocument();
    expect(screen.getByText('apple')).toBeInTheDocument();
    expect(fetchCalls(fetchMock, 'GET', '/api/share/view')[0].url).toBe('/api/share/view?token=tok%2F1');
  });

  it.each([
    ['an invalid link', () => jsonResponse({}, 404), tr('share.notFound')],
    ['a backend error', () => jsonResponse({ success: false, error: 'Nope' }, 500), 'Nope'],
    ['a malformed response', () => jsonResponse({ success: true, data: {} }), tr('share.loadError')],
  ])('shows an error for %s', async (_label, handler, message) => {
    setup(handler);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByRole('button', { name: tr('share.saveToMyBook') })).not.toBeInTheDocument();
  });

  it('saves a copy and links to it', async () => {
    const { fetchMock, user } = setup((_url, init) =>
      init.method === 'POST' ? jsonResponse({ success: true, data: { id: 'copy 1' } }, 201) : loaded()
    );
    await user.click(await screen.findByRole('button', { name: tr('share.saveToMyBook') }));

    expect(await screen.findByText(tr('share.saved'))).toBeInTheDocument();
    expect(fetchCalls(fetchMock, 'POST', '/api/share/view')[0].url).toBe('/api/share/view?token=tok%2F1');
    expect(screen.getByRole('button', { name: tr('share.saveToMyBook') })).toBeDisabled();

    await user.click(screen.getByRole('button', { name: tr('share.openSaved') }));
    expect(router.push).toHaveBeenCalledWith('/recipes/copy%201');
  });

  it.each([
    [409, tr('share.alreadyYours')],
    [500, tr('share.saveError')],
  ])('explains a %s when saving', async (status, message) => {
    const { user } = setup((_url, init) => (init.method === 'POST' ? jsonResponse({}, status) : loaded()));
    await user.click(await screen.findByRole('button', { name: tr('share.saveToMyBook') }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);

    await user.click(screen.getByRole('button', { name: tr('common.close') }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
  });

  it('asks visitors to sign in, keeping the link as callback', async () => {
    const { fetchMock, user } = setup(loaded, { authenticated: false });
    await user.click(await screen.findByRole('button', { name: tr('share.signInToSave') }));
    expect(router.push).toHaveBeenCalledWith('/login?callbackUrl=%2Fshare%2Ftok%2F1');
    expect(fetchCalls(fetchMock, 'POST', '/api/share/view')).toHaveLength(0);
  });

  it('disables saving while the session loads', async () => {
    sessionState.status = 'loading';
    setup(loaded, { authenticated: false });
    expect(await screen.findByRole('button', { name: tr('share.signInToSave') })).toBeDisabled();
  });
});
