import { getServerSession } from 'next-auth';
import { NextResponse, type NextRequest } from 'next/server';
import { authOptions } from '@/lib/auth';
import { recipesBackendBaseUrl, recipesProxyHeaders } from '@/lib/recipesBackend';

/**
 * Proxies for the feedback, import-report and admin endpoints. They forward the session
 * e-mail as well as the user id: reports show who sent them, and the backend checks admins
 * against ADMIN_EMAILS.
 */
async function forward(path: string, init?: { method: 'POST'; body: unknown }) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const res = await fetch(`${recipesBackendBaseUrl()}${path}`, {
    method: init?.method ?? 'GET',
    headers: {
      ...recipesProxyHeaders(userId, session.user.email),
      ...(init ? { 'Content-Type': 'application/json' } : {}),
    },
    ...(init ? { body: JSON.stringify(init.body) } : {}),
    cache: 'no-store',
  });

  const body = await res.json().catch(() => ({}));
  return NextResponse.json(body, { status: res.status });
}

/** GET `/api/admin<path>`. */
export async function forwardAdminGet(path: string) {
  return forward(`/api/admin${path}`);
}

/** POST the request's JSON body to `path`, answering 400 for a body that is not JSON. */
export async function forwardPostWithEmail(req: NextRequest, path: string) {
  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
  }
  return forward(path, { method: 'POST', body: payload });
}
