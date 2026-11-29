import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from 'vitest';

vi.mock('dns/promises', () => {
  const lookup = vi.fn();
  return { lookup, default: { lookup } };
});

import { lookup } from 'dns/promises';
import { fetchPage, ImportError } from '../src/recipeImport/fetchPage.js';
import { importRecipeFromUrl, isImportError } from '../src/recipeImport/index.js';

const lookupMock = vi.mocked(lookup) as unknown as ReturnType<typeof vi.fn>;
let fetchMock: MockInstance<typeof fetch>;

const htmlResponse = (body: string, init: ResponseInit = {}) =>
  new Response(body, { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' }, ...init });

const redirect = (location: string | null, status = 302) =>
  new Response(null, { status, headers: location ? { location } : {} });

async function importError(promise: Promise<unknown>): Promise<ImportError> {
  try {
    await promise;
  } catch (e) {
    if (e instanceof ImportError) return e;
    throw e;
  }
  throw new Error('Expected an ImportError');
}

beforeEach(() => {
  lookupMock.mockReset();
  lookupMock.mockResolvedValue([{ address: '93.184.216.34', family: 4 }]);
  fetchMock = vi.spyOn(globalThis, 'fetch');
});

afterEach(() => {
  fetchMock.mockRestore();
});

describe('fetchPage - URL validation', () => {
  it('rejects things that are not URLs', async () => {
    expect(await importError(fetchPage('not a url'))).toMatchObject({ status: 400, code: 'invalid_url' });
  });

  it.each(['ftp://example.com/file', 'file:///etc/passwd', 'javascript:alert(1)'])(
    'rejects the non-http(s) URL %s',
    async (url) => {
      expect(await importError(fetchPage(url))).toMatchObject({
        status: 400,
        code: 'unsupported_protocol',
        details: { protocol: new URL(url).protocol },
      });
      expect(fetchMock).not.toHaveBeenCalled();
    }
  );

  it.each([
    'http://127.0.0.1/',
    'http://0.0.0.0/',
    'http://10.1.2.3/',
    'http://169.254.169.254/latest/meta-data',
    'http://172.16.0.1/',
    'http://172.31.255.255/',
    'http://192.168.1.1/',
    'http://100.64.0.1/',
    'http://192.0.0.8/',
    'http://198.18.0.1/',
    'http://224.0.0.1/',
    'http://2130706433/',
    'http://[::]/',
    'http://[::1]/',
    'http://[fe80::1]/',
    'http://[fc00::1]/',
    'http://[fd12:3456::1]/',
    'http://[::ffff:127.0.0.1]/',
    'http://[::ffff:c0a8:101]/',
  ])('blocks the private address %s', async (url) => {
    expect(await importError(fetchPage(url))).toMatchObject({ status: 400, code: 'blocked_address' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(lookupMock).not.toHaveBeenCalled();
  });

  it.each(['http://172.32.0.1/', 'http://8.8.8.8/', 'http://[2606:4700::1111]/', 'http://[::ffff:808:808]/'])(
    'allows the public address %s without a DNS lookup',
    async (url) => {
      fetchMock.mockResolvedValue(htmlResponse('ok'));
      await expect(fetchPage(url)).resolves.toMatchObject({ html: 'ok' });
      expect(lookupMock).not.toHaveBeenCalled();
    }
  );

  it('blocks host names that resolve to a private address', async () => {
    lookupMock.mockResolvedValue([
      { address: '93.184.216.34', family: 4 },
      { address: '::ffff:10.0.0.1', family: 6 },
    ]);
    expect(await importError(fetchPage('http://localhost.example/'))).toMatchObject({
      code: 'blocked_address',
      details: { host: 'localhost.example', reason: 'resolves_to_private_ip' },
    });
    expect(lookupMock).toHaveBeenCalledWith('localhost.example', { all: true });
  });

  it('blocks host names that resolve to nothing', async () => {
    lookupMock.mockResolvedValue([]);
    expect(await importError(fetchPage('https://example.com/'))).toMatchObject({
      code: 'blocked_address',
      details: { reason: 'no_addresses' },
    });
  });

  it('reports DNS failures', async () => {
    lookupMock.mockRejectedValue(Object.assign(new Error('getaddrinfo ENOTFOUND'), { code: 'ENOTFOUND' }));
    expect(await importError(fetchPage('https://nope.invalid/'))).toMatchObject({
      status: 400,
      code: 'dns_failed',
      details: { host: 'nope.invalid', cause: { code: 'ENOTFOUND', message: 'getaddrinfo ENOTFOUND' } },
    });
  });
});

describe('fetchPage - downloading', () => {
  it('returns the HTML and final URL, requesting with manual redirects', async () => {
    fetchMock.mockResolvedValue(htmlResponse('<h1>Hi</h1>'));
    await expect(fetchPage('  https://example.com/r  ')).resolves.toEqual({
      html: '<h1>Hi</h1>',
      url: 'https://example.com/r',
      status: 200,
      contentType: 'text/html; charset=utf-8',
      redirects: 0,
      bytes: 11,
    });

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(url.toString()).toBe('https://example.com/r');
    expect(init.redirect).toBe('manual');
    expect((init.headers as Record<string, string>)['User-Agent']).toMatch(/MyRecipeBook/);
  });

  it('follows redirects, validating each hop', async () => {
    fetchMock
      .mockResolvedValueOnce(redirect('/next', 301))
      .mockResolvedValueOnce(redirect('https://other.example/final'))
      .mockResolvedValueOnce(htmlResponse('done'));

    await expect(fetchPage('https://example.com/start')).resolves.toMatchObject({
      html: 'done',
      url: 'https://other.example/final',
      redirects: 2,
    });
    expect(lookupMock).toHaveBeenCalledTimes(3);
  });

  it('refuses a redirect to a private address', async () => {
    fetchMock.mockResolvedValueOnce(redirect('http://127.0.0.1/admin'));
    expect(await importError(fetchPage('https://example.com/'))).toMatchObject({ code: 'blocked_address' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fails a redirect without a location', async () => {
    fetchMock.mockResolvedValueOnce(redirect(null));
    expect(await importError(fetchPage('https://example.com/'))).toMatchObject({
      status: 502,
      code: 'fetch_failed',
      details: { httpStatus: 302, reason: 'redirect_without_location' },
    });
  });

  it('gives up after too many redirects', async () => {
    fetchMock.mockImplementation(async () => redirect('/again'));
    expect(await importError(fetchPage('https://example.com/'))).toMatchObject({
      status: 502,
      code: 'too_many_redirects',
      details: { maxRedirects: 5 },
    });
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('maps network errors to fetch_failed', async () => {
    fetchMock.mockRejectedValue(
      new TypeError('fetch failed', { cause: Object.assign(new Error('refused'), { code: 'ECONNREFUSED' }) })
    );
    expect(await importError(fetchPage('https://example.com/'))).toMatchObject({
      status: 502,
      code: 'fetch_failed',
      details: {
        url: 'https://example.com/',
        reason: 'network_error',
        cause: { name: 'TypeError', message: 'fetch failed', cause: { code: 'ECONNREFUSED' } },
      },
    });
  });

  it('reports timeouts separately', async () => {
    fetchMock.mockRejectedValue(new DOMException('The operation timed out', 'TimeoutError'));
    expect(await importError(fetchPage('https://example.com/'))).toMatchObject({
      code: 'fetch_failed',
      details: { reason: 'timeout', timeoutMs: 10_000 },
    });
  });

  it.each([
    [404, 404],
    [500, 502],
    [429, 502],
  ])('maps HTTP %i to status %i', async (upstream, status) => {
    fetchMock.mockResolvedValue(htmlResponse('nope', { status: upstream }));
    expect(await importError(fetchPage('https://example.com/'))).toMatchObject({
      status,
      code: 'fetch_failed',
      details: { httpStatus: upstream, reason: 'http_error' },
    });
  });

  it.each([401, 402, 403, 451])('reports HTTP %i as an access failure', async (upstream) => {
    fetchMock.mockResolvedValue(htmlResponse('denied', { status: upstream }));
    expect(await importError(fetchPage('https://example.com/'))).toMatchObject({
      status: 502,
      code: 'access_denied',
      message: 'That website refused access to the importer',
      details: { httpStatus: upstream, reason: 'access_denied' },
    });
  });

  it('rejects non-HTML content', async () => {
    fetchMock.mockResolvedValue(
      new Response('%PDF', { status: 200, headers: { 'content-type': 'application/pdf' } })
    );
    expect(await importError(fetchPage('https://example.com/a.pdf'))).toMatchObject({
      status: 415,
      code: 'unsupported_content',
      details: { contentType: 'application/pdf' },
    });
  });

  it('accepts plain text and responses without a content type', async () => {
    fetchMock.mockResolvedValueOnce(new Response('plain'));
    await expect(fetchPage('https://example.com/')).resolves.toMatchObject({ html: 'plain' });

    fetchMock.mockResolvedValueOnce(new Response(new TextEncoder().encode('bytes')));
    await expect(fetchPage('https://example.com/')).resolves.toMatchObject({ html: 'bytes' });
  });

  it('returns an empty page for an empty body', async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 200 }));
    await expect(fetchPage('https://example.com/')).resolves.toMatchObject({ html: '' });
  });

  it('refuses pages larger than 2 MB', async () => {
    fetchMock.mockResolvedValue(htmlResponse('x'.repeat(2 * 1024 * 1024 + 1)));
    expect(await importError(fetchPage('https://example.com/'))).toMatchObject({
      status: 413,
      code: 'too_large',
      details: { limitBytes: 2 * 1024 * 1024 },
    });
  });
});

describe('importRecipeFromUrl', () => {
  const recipePage = `<script type="application/ld+json">${JSON.stringify({
    '@type': 'Recipe',
    name: 'Toast',
    recipeIngredient: ['2 slices bread'],
    image: '/toast.jpg',
  })}</script>`;

  it('downloads the page and returns a draft sourced from the final URL', async () => {
    fetchMock
      .mockResolvedValueOnce(redirect('https://example.com/final'))
      .mockResolvedValueOnce(htmlResponse(recipePage));

    await expect(importRecipeFromUrl('https://example.com/start')).resolves.toMatchObject({
      title: 'Toast',
      ingredients: [{ name: 'bread', amount: 2, unit: 'slice' }],
      imageUrl: 'https://example.com/toast.jpg',
      sourceUrl: 'https://example.com/final',
    });
  });

  it('fails with no_recipe_found when the page has no recipe', async () => {
    fetchMock.mockResolvedValue(htmlResponse('<h1>Blog</h1>'));
    expect(await importError(importRecipeFromUrl('https://example.com/'))).toMatchObject({
      status: 422,
      code: 'no_recipe_found',
    });
  });

  it('passes fetch errors through', async () => {
    expect(await importError(importRecipeFromUrl('ftp://example.com'))).toMatchObject({
      code: 'unsupported_protocol',
    });
  });
});

describe('isImportError', () => {
  it('recognises only ImportError instances', () => {
    expect(isImportError(new ImportError('x', 400, 'y'))).toBe(true);
    expect(isImportError(new Error('x'))).toBe(false);
    expect(isImportError({ status: 400, code: 'y' })).toBe(false);
  });
});
