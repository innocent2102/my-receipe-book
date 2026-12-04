import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ImportReportDialog, type ImportReportDetails } from '@/components/ImportReportDialog';
import type { ImportedRecipeDraft } from '@/lib/importDraft';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';

afterEach(() => {
  vi.unstubAllGlobals();
});

const draft: ImportedRecipeDraft = {
  title: 'Soup',
  ingredients: [{ name: 'Water', amount: 1, unit: 'l' }],
  instructions: ['Boil'],
  sourceUrl: 'https://example.com/soup',
};

function renderDialog(details: ImportReportDetails) {
  const user = userEvent.setup();
  const onClose = vi.fn();
  renderWithProviders(<ImportReportDialog open onClose={onClose} details={details} />);
  return { user, onClose };
}

describe('ImportReportDialog', () => {
  it('sends the imported recipe together with the comment', async () => {
    const fetchMock = stubFetch(() => jsonResponse({ success: true, data: { id: 'r1' } }, 201));
    const details: ImportReportDetails = { method: 'url', sourceUrl: draft.sourceUrl, aiUsed: true, draft };
    const { user, onClose } = renderDialog(details);

    expect(screen.getByText(tr('importReport.intro'))).toBeInTheDocument();
    await user.type(screen.getByRole('textbox', { name: tr('importReport.commentLabel') }), ' Steps missing ');
    await user.click(screen.getByRole('button', { name: tr('importReport.send') }));

    expect(await screen.findByText(tr('importReport.thanks'))).toBeInTheDocument();
    expect(fetchCalls(fetchMock, 'POST', '/api/import-reports')[0].body).toEqual({
      ...details,
      comment: 'Steps missing',
    });
    await user.click(screen.getByRole('button', { name: tr('common.close') }));
    expect(onClose).toHaveBeenCalled();
  });

  it('can report a failed import without a comment', async () => {
    const fetchMock = stubFetch(() => jsonResponse({ success: true }, 201));
    const { user } = renderDialog({ method: 'url', sourceUrl: 'https://x.test', errorCode: 'no_recipe_found' });

    expect(screen.getByText(tr('importReport.introFailed'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: tr('importReport.send') }));

    await screen.findByText(tr('importReport.thanks'));
    expect(fetchCalls(fetchMock, 'POST', '/api/import-reports')[0].body).toEqual({
      method: 'url',
      sourceUrl: 'https://x.test',
      errorCode: 'no_recipe_found',
    });
  });

  it('shows an error and keeps the comment when sending fails', async () => {
    stubFetch(() => jsonResponse({ success: false }, 500));
    const { user } = renderDialog({ method: 'photo', aiUsed: true, draft });

    await user.type(screen.getByRole('textbox', { name: tr('importReport.commentLabel') }), 'Wrong');
    await user.click(screen.getByRole('button', { name: tr('importReport.send') }));

    expect(await screen.findByText(tr('importReport.error'))).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: tr('importReport.commentLabel') })).toHaveValue('Wrong');
  });
});
