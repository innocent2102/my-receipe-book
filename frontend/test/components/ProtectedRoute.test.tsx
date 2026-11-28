import { describe, expect, it } from 'vitest';
import { screen } from '@testing-library/react';
import { ProtectedRoute } from '@/components/ProtectedRoute';
import { renderWithProviders } from '../utils/render';
import { router, sessionState, signedIn } from '../utils/nextMocks';

describe('ProtectedRoute', () => {
  it('shows a spinner while the session loads', () => {
    sessionState.status = 'loading';
    renderWithProviders(<ProtectedRoute>secret</ProtectedRoute>);
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
    expect(screen.queryByText('secret')).not.toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('redirects unauthenticated users to the login page', () => {
    renderWithProviders(<ProtectedRoute>secret</ProtectedRoute>);
    expect(screen.queryByText('secret')).not.toBeInTheDocument();
    expect(router.push).toHaveBeenCalledWith('/login');
  });

  it('renders children for signed-in users', () => {
    signedIn();
    renderWithProviders(<ProtectedRoute>secret</ProtectedRoute>);
    expect(screen.getByText('secret')).toBeInTheDocument();
    expect(router.push).not.toHaveBeenCalled();
  });
});
