import { Readability } from '@mozilla/readability';
import * as cheerio from 'cheerio';
import { JSDOM, VirtualConsole } from 'jsdom';

/** The part of a page worth sending to a model, plus facts about how it was obtained. */
export type PageContent = {
  title?: string;
  description?: string;
  /** Readable text with line breaks, "• " list items and "## " headings. */
  text: string;
  /** Raw JSON-LD that failed to parse but looks like a recipe - often a single stray comma. */
  brokenJsonLd: string[];
  source: 'readability' | 'body';
  /** Hardly any text and an empty app root: the recipe is probably rendered by JavaScript. */
  likelyClientRendered: boolean;
  truncated: boolean;
};

const MAX_TEXT = 20_000;
const MIN_READABLE = 400;
const CLIENT_RENDERED_BELOW = 200;
const MAX_BROKEN_BLOCKS = 2;
const MAX_BROKEN_BLOCK = 6_000;

const BLOCK_TAGS = 'p, div, section, article, header, footer, tr, br, ol, ul, table, figure, blockquote';
const NOISE_TAGS =
  'script, style, noscript, template, svg, iframe, nav, footer, form, button, aside, [aria-hidden="true"], [hidden]';
const APP_ROOTS = '#root, #__next, #app, #__nuxt, [data-reactroot], app-root';

/** HTML to plain text that keeps the structure a model needs: lines, list items, headings. */
export function htmlToText(html: string): string {
  const $ = cheerio.load(html);
  $(NOISE_TAGS).remove();
  $('h1, h2, h3, h4, h5, h6').each((_, el) => {
    $(el).prepend('\n## ').append('\n');
  });
  $('li').each((_, el) => {
    $(el).prepend('\n• ').append('\n');
  });
  $(BLOCK_TAGS).each((_, el) => {
    $(el).append('\n');
  });
  $('td, th').each((_, el) => {
    $(el).append(' ');
  });

  return $.root()
    .text()
    .split('\n')
    .map((line) => line.replace(/[^\S\n]+/g, ' ').trim())
    .filter((line, index, all) => line !== '' || (index > 0 && all[index - 1] !== ''))
    .join('\n')
    .trim();
}

function isValidJson(text: string): boolean {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
}

function collectBrokenJsonLd(document: Document): string[] {
  const broken: string[] = [];
  for (const script of document.querySelectorAll('script[type="application/ld+json" i]')) {
    const raw = script.textContent?.trim() ?? '';
    if (!raw || isValidJson(raw) || !/recipe|ingredient/i.test(raw)) continue;
    broken.push(raw.slice(0, MAX_BROKEN_BLOCK));
    if (broken.length >= MAX_BROKEN_BLOCKS) break;
  }
  return broken;
}

function metaContent(document: Document, names: string[]): string | undefined {
  for (const name of names) {
    const value = document
      .querySelector(`meta[name="${name}" i], meta[property="${name}" i]`)
      ?.getAttribute('content')
      ?.trim();
    if (value) return value;
  }
  return undefined;
}

/**
 * Reduces a page to its readable content with Mozilla Readability (Firefox Reader View),
 * so the model gets the recipe text instead of menus, ads and scripts - fewer tokens,
 * better answers. Scripts on the page are never executed.
 */
export function extractPageContent(html: string, url: string): PageContent {
  const dom = new JSDOM(html, { url, virtualConsole: new VirtualConsole() });
  try {
    const { document } = dom.window;

    // Readability rewrites the document, so read everything else first.
    const brokenJsonLd = collectBrokenJsonLd(document);
    const title = metaContent(document, ['og:title']) || document.title?.trim() || undefined;
    const description = metaContent(document, ['og:description', 'description']);
    const appRoot = document.querySelector(APP_ROOTS) !== null;
    const bodyText = htmlToText(document.body?.innerHTML ?? '');

    const article = new Readability(document).parse();
    const readable = article?.content ? htmlToText(article.content) : '';

    const useReadable = readable.length >= MIN_READABLE || readable.length >= bodyText.length;
    const text = useReadable ? readable : bodyText;

    return {
      title,
      description,
      text: text.slice(0, MAX_TEXT),
      brokenJsonLd,
      source: useReadable ? 'readability' : 'body',
      likelyClientRendered: appRoot && bodyText.length < CLIENT_RENDERED_BELOW,
      truncated: text.length > MAX_TEXT,
    };
  } finally {
    dom.window.close();
  }
}
