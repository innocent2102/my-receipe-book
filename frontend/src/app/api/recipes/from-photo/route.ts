import { getServerSession } from 'next-auth';
import { NextResponse, type NextRequest } from 'next/server';
import { authOptions } from '@/lib/auth';
import { recipesBackendBaseUrl, recipesProxyHeaders } from '@/lib/recipesBackend';
import { RECIPE_PHOTO_MAX_BYTES, RECIPE_PHOTO_TYPES } from '@/lib/recipePhoto';

/**
 * AI feature: reads a photo of a printed recipe and returns a draft. Nothing is saved -
 * the user reviews the draft on the add page first.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  const userId = session?.user?.id;
  if (!userId) {
    return NextResponse.json({ success: false, error: 'Unauthorized' }, { status: 401 });
  }

  const contentType = (req.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase();
  if (!RECIPE_PHOTO_TYPES.includes(contentType)) {
    return NextResponse.json(
      { success: false, error: 'Unsupported image type', code: 'unsupported_type' },
      { status: 415 }
    );
  }

  const body = await req.arrayBuffer();
  if (body.byteLength === 0) {
    return NextResponse.json({ success: false, error: 'Empty image', code: 'empty' }, { status: 400 });
  }
  if (body.byteLength > RECIPE_PHOTO_MAX_BYTES) {
    return NextResponse.json(
      { success: false, error: 'Image is too large', code: 'too_large' },
      { status: 413 }
    );
  }

  const res = await fetch(`${recipesBackendBaseUrl()}/api/recipes/from-photo`, {
    method: 'POST',
    headers: {
      ...recipesProxyHeaders(userId),
      'Content-Type': contentType,
    },
    body,
    cache: 'no-store',
  });

  // The backend's `code` drives the dialog's error message, so pass the body through.
  const payload = await res.json().catch(() => ({}));
  return NextResponse.json(payload, { status: res.status });
}
