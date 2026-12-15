import { logger, type LogContext } from '../logging/index.js';
import { AiProviderError } from '../recipeAi/errors.js';
import type { RecipeAiProvider } from '../recipeAi/provider.js';
import { assessDraft, draftFromAiRecipe, type RecipeDraft } from './extract.js';
import { describeCause, ImportError } from './fetchPage.js';

/**
 * YouTube import. Video facts come from the official YouTube Data API v3 - the video and
 * its audio are never downloaded, and no transcript is read. A recipe page linked in the
 * description is imported with the regular website importer (no AI); only when there is
 * none does the AI read the description, and only after the user agreed to it.
 */

const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'youtu.be',
]);
const VIDEO_ID = /^[\w-]{11}$/;

/** The 11-character video id of a watch, youtu.be, Shorts, live or embed link, else null. */
export function youTubeVideoId(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
  const host = url.hostname.replace(/^www\./, '').toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;

  const candidate =
    host === 'youtu.be'
      ? url.pathname.slice(1)
      : (url.searchParams.get('v') ?? url.pathname.replace(/^\/(embed|v|shorts|live)\//, ''));
  const id = candidate.split('/')[0] ?? '';
  return VIDEO_ID.test(id) ? id : null;
}

/** Whether the link points at a YouTube host at all (a broken video link still counts). */
export function isYouTubeHost(raw: string): boolean {
  try {
    return YOUTUBE_HOSTS.has(new URL(raw.trim()).hostname.replace(/^www\./, '').toLowerCase());
  } catch {
    return false;
  }
}

export const watchUrl = (id: string) => `https://www.youtube.com/watch?v=${id}`;

export type YouTubeVideo = {
  id: string;
  /** The canonical watch address, kept as the recipe's source. */
  url: string;
  title: string;
  description: string;
  channelTitle: string;
  /** YouTube's own thumbnail, which the API terms allow to be shown with the video. */
  thumbnailUrl?: string;
};

/** What the import dialog shows about the video. */
export type VideoSummary = { url: string; title: string; channelTitle: string; thumbnailUrl?: string };

export const summarizeVideo = ({ url, title, channelTitle, thumbnailUrl }: YouTubeVideo): VideoSummary => ({
  url,
  title,
  channelTitle,
  thumbnailUrl,
});

export type YouTubeClient = { fetchVideo(id: string): Promise<YouTubeVideo> };

const API_URL = 'https://www.googleapis.com/youtube/v3/videos';
const API_TIMEOUT_MS = 8_000;
const CACHE_TTL_MS = 10 * 60_000;
const CACHE_LIMIT = 200;
const QUOTA_REASONS = new Set(['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded', 'userRateLimitExceeded']);

/** The API key lives only on the backend; without one YouTube links cannot be imported. */
export function youTubeApiKeyFromEnv(env: NodeJS.ProcessEnv = process.env): string | null {
  const key = env.YOUTUBE_API_KEY?.trim();
  return key ? key : null;
}

export function youTubeUnavailable(details: Record<string, unknown> = {}): ImportError {
  return new ImportError(
    'YouTube cannot be reached right now. Please try again later.',
    503,
    'youtube_unavailable',
    details
  );
}

function videoUnavailable(details: Record<string, unknown> = {}): ImportError {
  return new ImportError('That video is unavailable or private', 404, 'video_unavailable', details);
}

type ApiThumbnail = { url?: string; width?: number };
type ApiVideo = {
  id?: string;
  snippet?: {
    title?: string;
    description?: string;
    channelTitle?: string;
    thumbnails?: Record<string, ApiThumbnail | undefined>;
  };
  status?: { privacyStatus?: string; uploadStatus?: string; embeddable?: boolean };
};

function bestThumbnail(thumbnails: Record<string, ApiThumbnail | undefined> = {}): string | undefined {
  for (const size of ['maxres', 'standard', 'high', 'medium', 'default']) {
    const url = thumbnails[size]?.url;
    if (url && /^https:\/\//.test(url)) return url;
  }
  return undefined;
}

/**
 * Calls `videos.list` (1 quota unit) and caches answers for a while, so importing the same
 * video again - e.g. after confirming the AI step - costs no extra quota.
 */
export function createYouTubeClient(
  apiKey: string,
  { fetchImpl, now = Date.now }: { fetchImpl?: typeof fetch; now?: () => number } = {}
): YouTubeClient {
  const cache = new Map<string, { video: YouTubeVideo; at: number }>();

  return {
    async fetchVideo(id) {
      const cached = cache.get(id);
      if (cached && now() - cached.at < CACHE_TTL_MS) return cached.video;

      const url = new URL(API_URL);
      url.searchParams.set('part', 'snippet,status');
      url.searchParams.set('id', id);
      url.searchParams.set('key', apiKey);

      let res: Response;
      try {
        res = await (fetchImpl ?? globalThis.fetch)(url, {
          signal: AbortSignal.timeout(API_TIMEOUT_MS),
          headers: { Accept: 'application/json' },
        });
      } catch (error) {
        throw youTubeUnavailable({ videoId: id, reason: 'network_error', cause: describeCause(error) });
      }

      const body = (await res.json().catch(() => null)) as {
        items?: ApiVideo[];
        error?: { code?: number; errors?: { reason?: string }[] };
      } | null;

      if (!res.ok) {
        const reasons = (body?.error?.errors ?? []).map((entry) => entry.reason ?? '');
        if (res.status === 429 || reasons.some((reason) => QUOTA_REASONS.has(reason))) {
          throw new ImportError(
            'Too many YouTube imports right now. Please try again later.',
            503,
            'youtube_quota',
            { videoId: id, httpStatus: res.status, reasons }
          );
        }
        // A rejected key or a YouTube outage: the user cannot fix it, so it is reported as an outage.
        throw youTubeUnavailable({ videoId: id, httpStatus: res.status, reasons });
      }

      const item = body?.items?.[0];
      const snippet = item?.snippet;
      if (!item || !snippet || item.status?.privacyStatus === 'private') {
        throw videoUnavailable({ videoId: id, privacyStatus: item?.status?.privacyStatus });
      }

      const video: YouTubeVideo = {
        id,
        url: watchUrl(id),
        title: (snippet.title ?? '').trim(),
        description: (snippet.description ?? '').trim(),
        channelTitle: (snippet.channelTitle ?? '').trim(),
        thumbnailUrl: bestThumbnail(snippet.thumbnails),
      };
      if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string);
      cache.set(id, { video, at: now() });
      return video;
    },
  };
}

const LINK = /https?:\/\/[^\s<>"'()]+/gi;
/** Links in a description that never lead to a recipe page. */
const NON_RECIPE_HOSTS = [
  'youtube.com',
  'youtu.be',
  'instagram.com',
  'facebook.com',
  'fb.me',
  'tiktok.com',
  'twitter.com',
  'x.com',
  'threads.net',
  't.me',
  'pinterest.com',
  'pin.it',
  'amazon.',
  'amzn.to',
  'patreon.com',
  'linktr.ee',
  'spotify.com',
  'music.apple.com',
  'discord.gg',
  'discord.com',
  'twitch.tv',
  'paypal.',
  'ko-fi.com',
  'buymeacoffee.com',
  'snapchat.com',
  'linkedin.com',
  'whatsapp.com',
];
const RECIPE_WORD = /recipe|przepis|rezept|receta|recette|ricetta|receita|recept/i;
export const MAX_DESCRIPTION_LINKS = 3;

function isNonRecipeHost(host: string): boolean {
  const bare = host.replace(/^www\./, '').toLowerCase();
  return NON_RECIPE_HOSTS.some((blocked) =>
    blocked.endsWith('.') ? bare.includes(blocked) : bare === blocked || bare.endsWith(`.${blocked}`)
  );
}

/**
 * Links in the description worth trying as a recipe page, best first: links on a line that
 * mentions a recipe, then the rest in their order. Social, shop and support links are skipped.
 * The website importer still applies its SSRF checks to every one of them.
 */
export function recipeLinksIn(description: string, limit = MAX_DESCRIPTION_LINKS): string[] {
  const scored: { url: string; score: number; order: number }[] = [];
  const seen = new Set<string>();
  for (const line of description.split('\n')) {
    for (const match of line.matchAll(LINK)) {
      const raw = match[0].replace(/[.,;:!?\]}>'"]+$/, '');
      let url: URL;
      try {
        url = new URL(raw);
      } catch {
        continue;
      }
      if (isNonRecipeHost(url.hostname)) continue;
      const key = url.toString();
      if (seen.has(key)) continue;
      seen.add(key);
      scored.push({ url: key, score: RECIPE_WORD.test(line) ? 0 : 1, order: scored.length });
    }
  }
  return scored
    .sort((a, b) => a.score - b.score || a.order - b.order)
    .slice(0, limit)
    .map((entry) => entry.url);
}

/** Below this much text (links removed) a description cannot hold a recipe. */
export const MIN_DESCRIPTION_CHARS = 80;
const MAX_DESCRIPTION_CHARS = 12_000;

export function insufficientDescription(details: Record<string, unknown> = {}): ImportError {
  return new ImportError(
    'The video description does not contain enough recipe information',
    422,
    'insufficient_description',
    details
  );
}

function descriptionText(description: string): string {
  return description.replace(LINK, ' ').replace(/\s+/g, ' ').trim();
}

/** The fields the user should fill in themselves because the source did not state them. */
export function missingFields(draft: RecipeDraft): string[] {
  const quality = assessDraft(draft);
  const missing = quality.missingFields.filter((field) => field !== 'tags');
  if (quality.ingredientsWithoutQuantity > 0) missing.push('quantities');
  return missing.map((field) => (field === 'imageUrl' ? 'image' : field));
}

export type YouTubeImportOptions = {
  /** The user confirmed the AI step (and its credit cost) for this video. */
  useAi?: boolean;
  /** Whether the user may use the AI step at all (configured and entitled). */
  aiAvailable: boolean;
  context?: LogContext;
};

export type YouTubeImportResult =
  | {
      kind: 'draft';
      draft: RecipeDraft;
      method: 'youtube-website' | 'youtube-ai';
      aiUsed: boolean;
      video: VideoSummary;
      /** The recipe page the draft came from, when it was linked in the description. */
      recipePageUrl?: string;
      missing: string[];
    }
  /** No linked recipe page: the AI can read the description once the user agrees. */
  | { kind: 'ai_confirmation_required'; video: VideoSummary };

const elapsed = (since: number) => Math.round(performance.now() - since);

/** The regular website import, run without AI on links found in the description. */
export type WebsiteImport = (
  url: string,
  options: { context?: LogContext }
) => Promise<{ draft: RecipeDraft; method: string }>;

export type YouTubeImporterDeps = {
  /** Null when no YouTube API key is configured. */
  client: YouTubeClient | null;
  /** Null when no AI is configured. */
  aiProvider: RecipeAiProvider | null;
  importWebsite: WebsiteImport;
};

/**
 * Adapts a YouTube video to the shared recipe draft model, so the rest of the app treats it
 * like any other import. The video stays the recipe's source and its channel the source name.
 */
export class YouTubeImporter {
  private readonly client: YouTubeClient | null;
  private readonly aiProvider: RecipeAiProvider | null;
  private readonly importWebsite: WebsiteImport;

  constructor({ client, aiProvider, importWebsite }: YouTubeImporterDeps) {
    this.client = client;
    this.aiProvider = aiProvider;
    this.importWebsite = importWebsite;
  }

  canImport(url: string): boolean {
    return isYouTubeHost(url);
  }

  async import(url: string, options: YouTubeImportOptions): Promise<YouTubeImportResult> {
    const startedAt = performance.now();
    const base: LogContext = { ...options.context, url, source: 'youtube', aiRequested: options.useAi === true };
    try {
      const result = await this.run(url, options, base);
      logger.info('recipe_import.youtube', {
        ...base,
        outcome: result.kind,
        method: result.kind === 'draft' ? result.method : undefined,
        aiUsed: result.kind === 'draft' ? result.aiUsed : false,
        missing: result.kind === 'draft' ? result.missing : undefined,
        durationMs: elapsed(startedAt),
      });
      return result;
    } catch (error) {
      if (error instanceof ImportError) {
        logger.warn('recipe_import.failed', {
          ...base,
          stage: 'youtube',
          code: error.code,
          status: error.status,
          reason: error.message,
          details: error.details,
          durationMs: elapsed(startedAt),
        });
      }
      // Anything else was a bug; the route reports it.
      throw error;
    }
  }

  private async run(url: string, options: YouTubeImportOptions, base: LogContext): Promise<YouTubeImportResult> {
    const id = youTubeVideoId(url);
    if (!id) throw new ImportError('That does not look like a YouTube video link', 400, 'invalid_url');
    if (!this.client) throw youTubeUnavailable({ reason: 'api_key_missing' });

    const video = await this.client.fetchVideo(id);
    const summary = summarizeVideo(video);
    const asVideoSource = (draft: RecipeDraft): RecipeDraft => ({
      ...draft,
      title: draft.title || video.title,
      videoUrl: video.url,
      sourceUrl: video.url,
      sourceName: video.channelTitle || undefined,
      imageUrl: draft.imageUrl ?? video.thumbnailUrl,
    });

    // A linked recipe page is the author's own written recipe, and reading it costs no AI.
    const tried: Record<string, unknown>[] = [];
    for (const link of recipeLinksIn(video.description)) {
      try {
        const { draft, method } = await this.importWebsite(link, {
          context: { ...base, via: 'youtube_description' },
        });
        // Only data the site published counts; guesses from the page markup could be anything.
        if (method === 'json-ld' || method === 'microdata') {
          const result = asVideoSource(draft);
          return {
            kind: 'draft',
            draft: result,
            method: 'youtube-website',
            aiUsed: false,
            video: summary,
            recipePageUrl: draft.sourceUrl,
            missing: missingFields(result),
          };
        }
        tried.push({ link, outcome: 'no_structured_recipe', method });
      } catch (error) {
        if (!(error instanceof ImportError)) throw error;
        tried.push({ link, outcome: 'failed', code: error.code });
      }
    }

    if (descriptionText(video.description).length < MIN_DESCRIPTION_CHARS) {
      throw insufficientDescription({ videoId: id, descriptionChars: video.description.length, tried });
    }
    if (!options.aiAvailable || !this.aiProvider) {
      throw new ImportError(
        'The video description could not be read automatically right now. Please try again later.',
        503,
        'ai_unavailable',
        { videoId: id, reason: this.aiProvider ? 'not_entitled' : 'ai_not_configured', tried }
      );
    }
    if (!options.useAi) return { kind: 'ai_confirmation_required', video: summary };

    const content = [
      `Video title: ${video.title}`,
      video.channelTitle ? `Channel: ${video.channelTitle}` : '',
      `Video description:\n${video.description.slice(0, MAX_DESCRIPTION_CHARS)}`,
    ]
      .filter(Boolean)
      .join('\n');

    let answer: Awaited<ReturnType<RecipeAiProvider['extractRecipe']>>;
    try {
      answer = await this.aiProvider.extractRecipe({ source: 'video-description', url: video.url, content });
    } catch (error) {
      if (error instanceof AiProviderError) {
        throw new ImportError(
          'The recipe could not be read from the video right now. Please try again later.',
          503,
          'ai_unavailable',
          { videoId: id, aiCode: error.code, aiMessage: error.message }
        );
      }
      throw error;
    }

    const draft = answer.recipe.isRecipe
      ? draftFromAiRecipe(
          { ...answer.recipe, title: answer.recipe.title || video.title },
          video.url,
          video.thumbnailUrl,
          video.channelTitle || undefined
        )
      : null;
    if (!draft) {
      throw insufficientDescription({
        videoId: id,
        notRecipeReason: answer.recipe.notRecipeReason ?? undefined,
        model: answer.model,
        usage: answer.usage,
      });
    }
    const result = asVideoSource(draft);
    return {
      kind: 'draft',
      draft: result,
      method: 'youtube-ai',
      aiUsed: true,
      video: summary,
      missing: missingFields(result),
    };
  }
}
