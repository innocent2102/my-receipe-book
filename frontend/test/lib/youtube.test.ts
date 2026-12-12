import { describe, expect, it } from 'vitest';
import { extractYouTubeId, isYouTubeUrl, youTubeEmbedUrl, youTubeThumbnailUrl } from '@/lib/youtube';

const ID = 'dQw4w9WgXcQ';

describe('extractYouTubeId', () => {
  it.each([
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s`,
    `https://m.youtube.com/watch?v=${ID}`,
    `https://music.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}`,
    `https://youtu.be/${ID}?si=abc`,
    `https://www.youtube.com/embed/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/live/${ID}/extra`,
    `http://www.youtube.com/v/${ID}`,
    `  https://youtu.be/${ID}  `,
  ])('extracts the id from %s', (url) => {
    expect(extractYouTubeId(url)).toBe(ID);
  });

  it.each([
    '',
    '   ',
    'not a url',
    `ftp://youtube.com/watch?v=${ID}`,
    `https://vimeo.com/${ID}`,
    `https://evil-youtube.com/watch?v=${ID}`,
    'https://www.youtube.com/watch?v=short',
    'https://www.youtube.com/',
    'javascript:alert(1)',
  ])('rejects %s', (url) => {
    expect(extractYouTubeId(url)).toBeNull();
  });
});

describe('isYouTubeUrl / youTubeEmbedUrl', () => {
  it('builds a privacy-enhanced embed url', () => {
    expect(isYouTubeUrl(`https://youtu.be/${ID}`)).toBe(true);
    expect(youTubeEmbedUrl(`https://youtu.be/${ID}`)).toBe(
      `https://www.youtube-nocookie.com/embed/${ID}`
    );
    expect(youTubeThumbnailUrl(`https://youtu.be/${ID}`)).toBe(`https://i.ytimg.com/vi/${ID}/hqdefault.jpg`);
  });

  it('returns false/null for non-YouTube links', () => {
    expect(youTubeThumbnailUrl('https://example.com')).toBeNull();
    expect(isYouTubeUrl('https://example.com')).toBe(false);
    expect(youTubeEmbedUrl('https://example.com')).toBeNull();
  });
});
