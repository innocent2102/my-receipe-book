/**
 * Web Share Target: the installed app appears in the system share sheet, and sharing a
 * page opens `/recipes?shareTitle=…&shareText=…&shareUrl=…` (see public/manifest.json).
 */
export const SHARE_PARAMS = ['shareUrl', 'shareText', 'shareTitle'] as const;

const LINK_PATTERN = /https?:\/\/[^\s<>"']+/i;

function httpUrl(candidate: string | null | undefined): string | undefined {
  const value = candidate?.trim().replace(/[).,;:!?\]}>'"]+$/, '');
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The link shared to the app, or null when the page was not opened from the share sheet.
 * Android apps often put the link in the text ("Banana pancakes https://…") rather than
 * in the url field, so the text and title are searched too.
 */
export function readSharedLink(search: string): { url?: string } | null {
  const params = new URLSearchParams(search);
  if (!SHARE_PARAMS.some((name) => params.has(name))) return null;

  const url =
    httpUrl(params.get('shareUrl')) ??
    httpUrl(params.get('shareText')?.match(LINK_PATTERN)?.[0]) ??
    httpUrl(params.get('shareTitle')?.match(LINK_PATTERN)?.[0]);
  return url ? { url } : {};
}

/** A same-site path to return to after signing in; anything else falls back to "/". */
export function safeCallbackUrl(search: string): string {
  const target = new URLSearchParams(search).get('callbackUrl');
  return target && target.startsWith('/') && !target.startsWith('//') && !target.startsWith('/\\')
    ? target
    : '/';
}
