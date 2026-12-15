import { getServerSession } from 'next-auth';
import { NextResponse, type NextRequest } from 'next/server';
import { authOptions } from '@/lib/auth';
import { recipesBackendBaseUrl, recipesProxyHeaders } from '@/lib/recipesBackend';

async function forward(userId: string, init: RequestInit = {}) {
  const res = await fetch(`${recipesBackendBaseUrl()}/api/user-settings`, {
    ...init,
    headers: {
      ...recipesProxyHeaders(userId),
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
    },
    cache: 'no-store',
  });
  const body = await res.json().catch(() => ({}));
  return NextResponse.json(body, { status: res.status });
}

async function currentUserId(): Promise<string | null> {
  const session = await getServerSession(authOptions);
  return session?.user?.id ?? null;
}

const unauthorized = () =>
  NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });

/** GET returns the user's preferences, e.g. calorie tracking and the daily limit. */
export async function GET() {
  const userId = await currentUserId();
  if (!userId) return unauthorized();
  return forward(userId);
}

/** PUT updates the given preferences. */
export async function PUT(req: NextRequest) {
  const userId = await currentUserId();
  if (!userId) return unauthorized();

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
  }
  return forward(userId, { method: 'PUT', body: JSON.stringify(payload) });
}
