import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import * as Sentry from '@sentry/nextjs';
import GlobalError from '@/app/global-error';

vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn() }));
vi.mock('next/error', () => ({
  default: ({ statusCode }: { statusCode: number }) => <p>error page {statusCode}</p>,
}));

afterEach(() => {
  vi.restoreAllMocks();
});

describe('GlobalError', () => {
  it('reports the error to Sentry once and renders the generic error page', () => {
    // <html> inside the test container triggers a DOM nesting warning.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const error = Object.assign(new Error('boom'), { digest: 'abc' });

    const { rerender } = render(<GlobalError error={error} />);
    rerender(<GlobalError error={error} />);

    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
    expect(Sentry.captureException).toHaveBeenCalledWith(error);
    expect(screen.getByText('error page 0')).toBeInTheDocument();
  });
});
