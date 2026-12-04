import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { FeedbackDialog } from '@/components/FeedbackDialog';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';

/** MUI Rating derives hover from layout, which jsdom lacks, so stars are picked without a pointer move. */
function pickStars(count: number) {
  fireEvent.click(screen.getByRole('radio', { name: tr('feedback.starLabel', { count }) }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function renderDialog(onClose = vi.fn()) {
  const user = userEvent.setup();
  renderWithProviders(<FeedbackDialog open onClose={onClose} />);
  return { user, onClose };
}

describe('FeedbackDialog', () => {
  it('needs a rating before it can be sent', async () => {
    const { user } = renderDialog();
    const send = screen.getByRole('button', { name: tr('feedback.send') });
    expect(send).toBeDisabled();

    pickStars(3);
    expect(send).toBeEnabled();
  });

  it('sends the rating, comment and current page, then thanks the user', async () => {
    const fetchMock = stubFetch(() => jsonResponse({ success: true, data: { id: 'f1' } }, 201));
    const { user, onClose } = renderDialog();

    pickStars(2);
    await user.type(screen.getByRole('textbox', { name: tr('feedback.commentLabel') }), '  The planner crashes  ');
    await user.click(screen.getByRole('button', { name: tr('feedback.send') }));

    expect(await screen.findByText(tr('feedback.thanks'))).toBeInTheDocument();
    const [call] = fetchCalls(fetchMock, 'POST', '/api/feedback');
    expect(call.body).toEqual({
      rating: 2,
      comment: 'The planner crashes',
      page: window.location.pathname,
      userAgent: navigator.userAgent,
    });

    await user.click(screen.getByRole('button', { name: tr('common.close') }));
    expect(onClose).toHaveBeenCalled();
  });

  it('leaves out an empty comment', async () => {
    const fetchMock = stubFetch(() => jsonResponse({ success: true }, 201));
    const { user } = renderDialog();

    pickStars(5);
    await user.click(screen.getByRole('button', { name: tr('feedback.send') }));

    await screen.findByText(tr('feedback.thanks'));
    expect(fetchCalls(fetchMock, 'POST', '/api/feedback')[0].body).not.toHaveProperty('comment');
  });

  it('shows an error and keeps the form when sending fails', async () => {
    stubFetch(() => jsonResponse({ success: false }, 500));
    const { user } = renderDialog();

    pickStars(4);
    await user.type(screen.getByRole('textbox', { name: tr('feedback.commentLabel') }), 'Bug');
    await user.click(screen.getByRole('button', { name: tr('feedback.send') }));

    expect(await screen.findByText(tr('feedback.error'))).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: tr('feedback.commentLabel') })).toHaveValue('Bug');
    expect(screen.queryByText(tr('feedback.thanks'))).not.toBeInTheDocument();
  });
});
