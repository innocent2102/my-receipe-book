/** Server-side: URL and headers for proxying to the Express recipes API. */

export function recipesBackendBaseUrl(): string {
  return (process.env.BACKEND_URL || 'http://localhost:3001').replace(/\/$/, '');
}

/** `email` is forwarded only where the backend needs it: feedback and the admin check. */
export function recipesProxyHeaders(sessionUserId: string, email?: string | null): HeadersInit {
  const headers: Record<string, string> = {
    'X-User-Id': sessionUserId,
  };
  const trimmedEmail = email?.trim();
  if (trimmedEmail) {
    headers['X-User-Email'] = trimmedEmail;
  }
  const secret = process.env.RECIPES_PROXY_SECRET?.trim();
  if (secret) {
    headers['X-Recipes-Proxy-Secret'] = secret;
  }
  return headers;
}

/** Headers for endpoints that need no session, e.g. reading a shared recipe by token. */
export function publicProxyHeaders(): HeadersInit {
  const secret = process.env.RECIPES_PROXY_SECRET?.trim();
  return secret ? { 'X-Recipes-Proxy-Secret': secret } : {};
}
