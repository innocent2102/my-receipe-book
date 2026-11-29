import { describe, expect, it } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import LoginPage from '@/app/login/page';
import { renderWithProviders, tr } from '../utils/render';
import { getProviders, getSession, router, signIn } from '../utils/nextMocks';

const google = { google: { id: 'google', name: 'Google', type: 'oauth', signinUrl: '', callbackUrl: '' } };

function signInButton() {
  return screen.getByRole('button', { name: new RegExp(`${tr('login.signInWithGoogle')}|${tr('login.signingIn')}`) });
}

describe('LoginPage', () => {
  it('explains when Google sign-in is not configured', async () => {
    getProviders.mockResolvedValue({});
    renderWithProviders(<LoginPage />);
    expect(await screen.findByText(tr('login.notConfigured'))).toBeInTheDocument();
    expect(signInButton()).toBeDisabled();
  });

  it('redirects users who are already signed in', async () => {
    getSession.mockResolvedValue({ user: { name: 'Ada' } });
    renderWithProviders(<LoginPage />);
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/'));
  });

  it('signs in with Google and goes home', async () => {
    getProviders.mockResolvedValue(google);
    signIn.mockResolvedValue({ ok: true });
    renderWithProviders(<LoginPage />);
    await waitFor(() => expect(signInButton()).toBeEnabled());

    await userEvent.click(signInButton());

    expect(signIn).toHaveBeenCalledWith('google', { callbackUrl: '/', redirect: false });
    await waitFor(() => expect(router.refresh).toHaveBeenCalled());
    expect(router.push).toHaveBeenCalledWith('/');
  });

  it.each([
    ['OAuthSignin', 'login.errorNotConfigured'],
    ['Configuration', 'login.errorNotConfigured'],
    ['AccessDenied', 'login.errorGeneric'],
  ] as const)('maps the %s error to a message', async (code, key) => {
    getProviders.mockResolvedValue(google);
    signIn.mockResolvedValue({ ok: false, error: code });
    renderWithProviders(<LoginPage />);
    await waitFor(() => expect(signInButton()).toBeEnabled());

    await userEvent.click(signInButton());

    expect(await screen.findByText(tr(key))).toBeInTheDocument();
    expect(signInButton()).toBeEnabled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it('shows a message when signing in throws', async () => {
    getProviders.mockResolvedValue(google);
    signIn.mockRejectedValue(new Error('network'));
    renderWithProviders(<LoginPage />);
    await waitFor(() => expect(signInButton()).toBeEnabled());
    await userEvent.click(signInButton());
    expect(await screen.findByText(tr('login.errorDuringSignIn'))).toBeInTheDocument();
  });

  it('returns to a safe callbackUrl after signing in', async () => {
    window.history.replaceState(null, '', '/login?callbackUrl=%2Frecipes%3FshareUrl%3Dx');
    getProviders.mockResolvedValue(google);
    signIn.mockResolvedValue({ ok: true });
    renderWithProviders(<LoginPage />);
    await waitFor(() => expect(signInButton()).toBeEnabled());

    await userEvent.click(signInButton());

    expect(signIn).toHaveBeenCalledWith('google', { callbackUrl: '/recipes?shareUrl=x', redirect: false });
    await waitFor(() => expect(router.push).toHaveBeenCalledWith('/recipes?shareUrl=x'));
    window.history.replaceState(null, '', '/');
  });

  it('links to the features page', async () => {
    renderWithProviders(<LoginPage />);
    await userEvent.click(screen.getByRole('button', { name: tr('features.menu') }));
    expect(router.push).toHaveBeenCalledWith('/features');
  });
});
