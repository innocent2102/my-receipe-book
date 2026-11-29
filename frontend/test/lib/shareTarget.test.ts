import { describe, expect, it } from 'vitest';
import { readSharedLink, safeCallbackUrl } from '@/lib/shareTarget';

describe('readSharedLink', () => {
  it('returns null when the page was not opened from the share sheet', () => {
    expect(readSharedLink('')).toBeNull();
    expect(readSharedLink('?q=soup')).toBeNull();
  });

  it('prefers the url field', () => {
    expect(readSharedLink('?shareUrl=https%3A%2F%2Fa.com%2Fsoup&shareText=https%3A%2F%2Fb.com')).toEqual({
      url: 'https://a.com/soup',
    });
  });

  it('finds the link inside the text, then the title, and trims trailing punctuation', () => {
    expect(readSharedLink('?shareText=Banana%20pancakes%20(https%3A%2F%2Fa.com%2Fp).')).toEqual({
      url: 'https://a.com/p',
    });
    expect(readSharedLink('?shareTitle=See%20https%3A%2F%2Fa.com%2Ft&shareText=none')).toEqual({
      url: 'https://a.com/t',
    });
  });

  it('ignores non-http links and reports when nothing usable was shared', () => {
    expect(readSharedLink('?shareUrl=javascript%3Aalert(1)&shareText=hello')).toEqual({});
    expect(readSharedLink('?shareUrl=ftp%3A%2F%2Fa.com')).toEqual({});
  });
});

describe('safeCallbackUrl', () => {
  it.each([
    ['?callbackUrl=%2Frecipes%3FshareUrl%3Dx', '/recipes?shareUrl=x'],
    ['', '/'],
    ['?callbackUrl=https%3A%2F%2Fevil.com', '/'],
    ['?callbackUrl=%2F%2Fevil.com', '/'],
    ['?callbackUrl=%2F%5Cevil.com', '/'],
  ])('%s -> %s', (search, expected) => {
    expect(safeCallbackUrl(search)).toBe(expected);
  });
});
