import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ImportFromUrlDialog } from '@/components/ImportFromUrlDialog';
import { takeImport, takeImportDraft } from '@/lib/importDraft';
import { jsonResponse, renderWithProviders, tr } from '../utils/render';
import { router } from '../utils/nextMocks';

afterEach(() => {
  vi.unstubAllGlobals();
});

const draft = {
  title: 'Imported soup',
  ingredients: [{ name: 'Water', amount: 1, unit: 'l' }, { name: 'Salt', amount: 1, unit: 'tsp' }],
  instructions: ['Boil'],
  sourceUrl: 'https://example.com/soup',
};

function setup(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock);
  const onClose = vi.fn();
  renderWithProviders(<ImportFromUrlDialog open onClose={onClose} />);
  return { onClose, user: userEvent.setup() };
}

const urlField = () => screen.getByLabelText(tr('urlImport.urlLabel'));
const fetchButton = () => screen.getByRole('button', { name: tr('urlImport.fetch') });

describe('ImportFromUrlDialog', () => {
  it('fetches a draft, previews it and continues to the add page', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: draft }));
    const { onClose, user } = setup(fetchMock);
    expect(fetchButton()).toBeDisabled();

    await user.type(urlField(), '  https://example.com/soup ');
    await user.click(fetchButton());

    expect(await screen.findByText('Imported soup')).toBeInTheDocument();
    expect(screen.getByText(tr('urlImport.summary', { ingredients: 2, steps: 1 }))).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/recipes/from-url', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: 'https://example.com/soup' }),
    });

    await user.click(screen.getByRole('button', { name: tr('urlImport.continue') }));
    expect(onClose).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith('/recipes/add');
    expect(takeImportDraft()).toEqual(draft);
  });

  it('submits with Enter', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: draft }));
    const { user } = setup(fetchMock);
    await user.type(urlField(), 'https://example.com{Enter}');
    expect(await screen.findByText('Imported soup')).toBeInTheDocument();
    expect(screen.getByText(tr('urlImport.reviewHint'))).toBeInTheDocument();
    expect(screen.queryByText(tr('urlImport.aiNotice'))).toBeNull();
  });

  it('warns that AI read the page when the backend used it', async () => {
    const { user } = setup(
      vi.fn().mockResolvedValue(
        jsonResponse({ success: true, data: draft, meta: { method: 'ai', aiUsed: true } })
      )
    );
    await user.type(urlField(), 'https://example.com{Enter}');
    expect(await screen.findByText(tr('urlImport.aiNotice'))).toBeInTheDocument();
    expect(screen.queryByText(tr('urlImport.reviewHint'))).toBeNull();
  });

  it('imports again with AI on request and says so', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ success: true, data: draft, meta: { aiUsed: false, aiAvailable: true } }))
      .mockResolvedValueOnce(
        jsonResponse({ success: true, data: { ...draft, title: 'AI soup' }, meta: { aiUsed: true, aiAvailable: true } })
      );
    const { user } = setup(fetchMock);
    await user.type(urlField(), 'https://example.com/soup{Enter}');
    await screen.findByText('Imported soup');
    expect(
      within(screen.getByRole('button', { name: tr('urlImport.retryWithAi') })).getByText(tr('ai.badge'))
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: tr('urlImport.retryWithAi') }));

    expect(await screen.findByText('AI soup')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/recipes/from-url',
      expect.objectContaining({ body: JSON.stringify({ url: 'https://example.com/soup', forceAi: true }) })
    );
    expect(screen.getByText(tr('urlImport.aiRequestedNotice'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr('urlImport.retryWithAi') })).toBeNull();
  });

  it('keeps the regular draft when the AI retry fails', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ success: true, data: draft, meta: { aiUsed: false, aiAvailable: true } }))
      .mockResolvedValueOnce(jsonResponse({ success: false, code: 'ai_unavailable' }, 503));
    const { user } = setup(fetchMock);
    await user.type(urlField(), 'https://example.com/soup{Enter}');
    await screen.findByText('Imported soup');

    await user.click(screen.getByRole('button', { name: tr('urlImport.retryWithAi') }));

    expect(await screen.findByText(tr('urlImport.error.ai_unavailable'))).toBeInTheDocument();
    expect(screen.getByText('Imported soup')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: tr('urlImport.continue') })).toBeEnabled();
  });

  it('does not offer the AI retry when AI is not configured', async () => {
    const { user } = setup(vi.fn().mockResolvedValue(jsonResponse({ success: true, data: draft, meta: { aiAvailable: false } })));
    await user.type(urlField(), 'https://example.com/soup{Enter}');
    await screen.findByText('Imported soup');
    expect(screen.queryByRole('button', { name: tr('urlImport.retryWithAi') })).toBeNull();
  });

  it.each([
    ['no_recipe_found', tr('urlImport.error.no_recipe_found')],
    ['access_denied', tr('urlImport.error.access_denied')],
    ['client_rendered', tr('urlImport.error.client_rendered')],
    ['ai_unavailable', tr('urlImport.error.ai_unavailable')],
    ['something_else', tr('urlImport.error.generic')],
  ])('maps error code %s to a message', async (code, message) => {
    const { user } = setup(vi.fn().mockResolvedValue(jsonResponse({ success: false, code }, 422)));
    await user.type(urlField(), 'https://example.com');
    await user.click(fetchButton());
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr('urlImport.continue') })).toBeNull();
  });

  it('shows a fetch error when the request fails', async () => {
    const { user } = setup(vi.fn().mockRejectedValue(new TypeError('offline')));
    await user.type(urlField(), 'https://example.com');
    await user.click(fetchButton());
    expect(await screen.findByText(tr('urlImport.error.fetch_failed'))).toBeInTheDocument();
  });

  it('remembers that the draft came from a link and whether AI read it', async () => {
    const { user } = setup(
      vi.fn().mockResolvedValue(jsonResponse({ success: true, data: draft, meta: { aiUsed: true } }))
    );
    await user.type(urlField(), 'https://example.com/soup{Enter}');
    await screen.findByText('Imported soup');
    await user.click(screen.getByRole('button', { name: tr('urlImport.continue') }));
    expect(takeImport()).toEqual({ draft, info: { method: 'url', aiUsed: true } });
  });

  it('lets the user report a failed import with its address and error code', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input) === '/api/import-reports'
        ? jsonResponse({ success: true }, 201)
        : jsonResponse({ success: false, code: 'no_recipe_found' }, 422)
    );
    const { user } = setup(fetchMock);
    await user.type(urlField(), ' https://example.com/soup {Enter}');
    await screen.findByText(tr('urlImport.error.no_recipe_found'));

    await user.click(screen.getByRole('button', { name: tr('importReport.button') }));
    await user.click(screen.getByRole('button', { name: tr('importReport.send') }));

    expect(await screen.findByText(tr('importReport.thanks'))).toBeInTheDocument();
    const reportCall = fetchMock.mock.calls.find(([input]) => String(input) === '/api/import-reports') as unknown as [
      string,
      RequestInit,
    ];
    expect(JSON.parse(String(reportCall[1].body))).toEqual({
      method: 'url',
      sourceUrl: 'https://example.com/soup',
      aiUsed: false,
      errorCode: 'no_recipe_found',
    });
  });

  it('fetches a shared link as soon as it opens, only once', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: draft }));
    vi.stubGlobal('fetch', fetchMock);
    const { rerender } = renderWithProviders(
      <ImportFromUrlDialog open onClose={vi.fn()} initialUrl="https://example.com/soup" />
    );
    expect(await screen.findByText('Imported soup')).toBeInTheDocument();
    expect(urlField()).toHaveValue('https://example.com/soup');

    rerender(<ImportFromUrlDialog open onClose={vi.fn()} initialUrl="https://example.com/soup" />);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('editing the url discards the preview; cancel resets and closes', async () => {
    const { onClose, user } = setup(vi.fn().mockResolvedValue(jsonResponse({ success: true, data: draft })));
    await user.type(urlField(), 'https://example.com');
    await user.click(fetchButton());
    await screen.findByText('Imported soup');

    await user.type(urlField(), '/x');
    expect(screen.queryByText('Imported soup')).toBeNull();

    await user.click(screen.getByRole('button', { name: tr('common.cancel') }));
    expect(onClose).toHaveBeenCalled();
    await waitFor(() => expect(urlField()).toHaveValue(''));
  });
});

describe('ImportFromUrlDialog with YouTube links', () => {
  const videoUrl = 'https://youtu.be/dQw4w9WgXcQ';
  const video = { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', title: 'Easy shakshuka', channelTitle: 'Cook With Ana' };
  const videoDraft = {
    title: 'Shakshuka',
    ingredients: [{ name: 'eggs', amount: 4, unit: '' }],
    instructions: ['Poach the eggs.'],
    sourceUrl: video.url,
    sourceName: 'Cook With Ana',
    videoUrl: video.url,
  };

  it('asks before the AI reads the description and only then sends useAi', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: null,
          meta: { source: 'youtube', aiConfirmationRequired: true, aiCredits: 1, video },
        })
      )
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          data: videoDraft,
          meta: { source: 'youtube', method: 'youtube-ai', aiUsed: true, video, missing: ['servings', 'time', 'bogus'] },
        })
      );
    const { user } = setup(fetchMock);
    await user.type(urlField(), `${videoUrl}{Enter}`);

    expect(await screen.findByText(tr('urlImport.youtube.aiConfirm', { credits: 1 }))).toBeInTheDocument();
    expect(screen.getByText(tr('urlImport.youtube.video', { channel: 'Cook With Ana' }))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr('urlImport.continue') })).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: new RegExp(tr('urlImport.youtube.readWithAi')) }));

    expect(await screen.findByText('Shakshuka')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/recipes/from-url',
      expect.objectContaining({ body: JSON.stringify({ url: videoUrl, useAi: true }) })
    );
    expect(screen.getByText(tr('urlImport.youtube.aiNotice'))).toBeInTheDocument();
    const fields = `${tr('importMissing.time')}, ${tr('importMissing.servings')}`;
    expect(screen.getByText(tr('urlImport.missing', { fields }))).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: tr('urlImport.continue') }));
    expect(takeImport()).toEqual({
      draft: videoDraft,
      info: { method: 'url', aiUsed: true, missing: ['time', 'servings'] },
    });
  });

  it('says the recipe came from the linked page and warns about a saved duplicate', async () => {
    const { user } = setup(
      vi.fn().mockResolvedValue(
        jsonResponse({
          success: true,
          data: videoDraft,
          meta: {
            source: 'youtube',
            method: 'youtube-website',
            aiUsed: false,
            video,
            missing: [],
            duplicate: { id: 'r-1', title: 'My shakshuka' },
          },
        })
      )
    );
    await user.type(urlField(), `${videoUrl}{Enter}`);

    expect(await screen.findByText(tr('urlImport.youtube.websiteFound'))).toBeInTheDocument();
    expect(screen.getByText(tr('urlImport.duplicate', { title: 'My shakshuka' }), { exact: false })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: tr('urlImport.duplicateOpen') })).toHaveAttribute('href', '/recipes/r-1');
  });

  it.each(['video_unavailable', 'youtube_unavailable', 'youtube_quota', 'insufficient_description'])(
    'explains the %s error',
    async (code) => {
      const { user } = setup(vi.fn().mockResolvedValue(jsonResponse({ success: false, code }, 503)));
      await user.type(urlField(), `${videoUrl}{Enter}`);
      expect(await screen.findByText(tr(`urlImport.error.${code}` as never))).toBeInTheDocument();
    }
  );
});