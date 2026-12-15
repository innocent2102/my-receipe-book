import { getServerSession } from 'next-auth';
import { NextResponse, type NextRequest } from 'next/server';
import { authOptions } from '@/lib/auth';
import { recipesBackendBaseUrl, recipesProxyHeaders } from '@/lib/recipesBackend';

/**
 * Counts the calories of a recipe with AI. With `{ recipeId }` the saved recipe gets the
 * result; with a draft from the recipe form only the estimate comes back.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  let payload: unknown;
  try {
    payload = await req.json();
  } catch {
    return NextResponse.json({ success: false, error: 'Invalid request body' }, { status: 400 });
  }

  const res = await fetch(`${recipesBackendBaseUrl()}/api/recipes/calorie-estimate`, {
    method: 'POST',
    headers: {
      ...recipesProxyHeaders(userId),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
    cache: 'no-store',
  });

  // The backend's `code` drives the error message, so pass the body through.
  const body = await res.json().catch(() => ({}));
  return NextResponse.json(body, { status: res.status });
}
