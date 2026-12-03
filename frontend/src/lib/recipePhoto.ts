import type { ImportedRecipeDraft } from './importDraft';

/** What the AI can read; other formats (e.g. HEIC) are converted to JPEG when the browser can. */
export const RECIPE_PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
/** Mirrors MAX_RECIPE_PHOTO_BYTES in backend/src/routes/recipes.ts. */
export const RECIPE_PHOTO_MAX_BYTES = 10 * 1024 * 1024;

/** Long enough for small cookbook print to stay readable, small enough for a quick upload. */
const MAX_EDGE = 2048;
const JPEG_QUALITY = 0.85;

/**
 * Shrinks a phone photo to at most 2048 px on its longer edge and re-encodes it as JPEG,
 * which also turns formats the AI cannot read (such as HEIC) into JPEG when the browser
 * can decode them. Falls back to the original file when the browser cannot do this.
 */
export async function prepareRecipePhoto(file: Blob): Promise<Blob> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;

  try {
    const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const supported = RECIPE_PHOTO_TYPES.includes(file.type);
    if (scale === 1 && supported) {
      bitmap.close();
      return file;
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d');
    if (!context) {
      bitmap.close();
      return file;
    }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();

    const jpeg = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY)
    );
    return jpeg ?? file;
  } catch {
    // Undecodable here (e.g. HEIC outside Safari): let the size/type checks report it.
    return file;
  }
}

export type PhotoImportResult = { draft: ImportedRecipeDraft } | { errorCode: string };

/** Sends the photo to the AI through our proxy and returns the recipe draft it read. */
export async function readRecipeFromPhoto(photo: Blob): Promise<PhotoImportResult> {
  if (!RECIPE_PHOTO_TYPES.includes(photo.type)) return { errorCode: 'unsupported_type' };
  if (photo.size > RECIPE_PHOTO_MAX_BYTES) return { errorCode: 'too_large' };

  try {
    const res = await fetch('/api/recipes/from-photo', {
      method: 'POST',
      headers: { 'Content-Type': photo.type },
      body: photo,
    });
    const json = (await res.json().catch(() => ({}))) as {
      success?: boolean;
      code?: string;
      data?: ImportedRecipeDraft;
    };

    if (!res.ok || !json.success || !json.data) {
      return { errorCode: json.code ?? (res.status === 413 ? 'too_large' : 'generic') };
    }
    return { draft: json.data };
  } catch {
    return { errorCode: 'network' };
  }
}
