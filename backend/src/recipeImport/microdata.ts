import * as cheerio from 'cheerio';
import type { Cheerio, CheerioAPI } from 'cheerio';
import type { Element } from 'domhandler';

/**
 * Schema.org microdata reader. Several large recipe sites (notably Polish ones)
 * publish `itemprop` markup instead of JSON-LD, so this is a first-class source
 * rather than a fallback hack.
 */

const VALUE_ATTRIBUTES: Record<string, string> = {
  meta: 'content',
  time: 'datetime',
  link: 'href',
  a: 'href',
  img: 'src',
  data: 'value',
};

function propertyValue($: CheerioAPI, el: Element): string {
  const node = $(el);
  const tag = el.tagName?.toLowerCase() ?? '';

  const attribute = VALUE_ATTRIBUTES[tag];
  if (attribute) {
    const value = node.attr(attribute);
    if (value) return value.trim();
  }

  // `content` is also valid on ordinary elements.
  const content = node.attr('content');
  if (content) return content.trim();

  return blockText($, node);
}

/**
 * Reads an element's text while keeping block boundaries as newlines. Sites often mark
 * a whole article as `recipeInstructions`, so individual paragraphs and list items have
 * to stay separate to become usable steps.
 */
export function blockText($: CheerioAPI, node: Cheerio<Element>): string {
  const clone = node.clone();
  clone.find('script, style, noscript, iframe, ins, figure, .adsbygoogle').remove();
  clone.find('br').replaceWith('\n');

  const blocks: string[] = [];
  clone.find('p, li').each((_, block) => {
    // Skip wrappers; only the innermost blocks carry the actual text.
    if ($(block).find('p, li').length > 0) return;
    const text = $(block).text();
    if (text.trim()) blocks.push(text);
  });

  const text = blocks.length > 0 ? blocks.join('\n') : clone.text();
  return text
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '')
    .join('\n');
}

/** `schema:recipeYield` / `https://schema.org/Recipe` -> `recipeYield` / `Recipe`. */
export function localName(value: string): string {
  return value.trim().replace(/[/#]+$/, '').split(/[/#:]/).pop() ?? '';
}

/** Microdata (`itemprop`/`itemscope`) and RDFa (`property`/`typeof`) share one reader. */
type Syntax = { prop: string; scope: string };
const MICRODATA: Syntax = { prop: 'itemprop', scope: 'itemscope' };
const RDFA: Syntax = { prop: 'property', scope: 'typeof' };

// A property that is itself an item (HowToStep, ImageObject, VideoObject) is reduced to
// its most useful nested value: step text first, then the media address. Nutrition is
// reduced to its calories.
const NESTED_VALUE_PROPS = ['text', 'embedUrl', 'contentUrl', 'url', 'calories'];

function nestedValue($: CheerioAPI, el: Element, syntax: Syntax): string {
  const children = $(el).find(`[${syntax.prop}]`);
  for (const wanted of NESTED_VALUE_PROPS) {
    const values = children
      .filter((_, child) =>
        ($(child).attr(syntax.prop) ?? '').split(/\s+/).some((name) => localName(name) === wanted)
      )
      .toArray()
      .map((child) => propertyValue($, child))
      .filter(Boolean);
    // A HowToSection holds several steps, one per line.
    if (values.length > 0) return wanted === 'text' ? values.join('\n') : values[0];
  }
  return blockText($, $(el));
}

/** Collects property values that belong to this scope, skipping nested item scopes. */
function readScope(
  $: CheerioAPI,
  scope: Cheerio<Element>,
  syntax: Syntax
): Record<string, string[]> {
  const result: Record<string, string[]> = {};

  scope.find(`[${syntax.prop}]`).each((_, el) => {
    // Ignore properties owned by a nested scope (e.g. nutrition, author).
    const owner = $(el).parentsUntil(scope).filter(`[${syntax.scope}]`).first();
    if (owner.length > 0) return;

    const names = ($(el).attr(syntax.prop) ?? '').split(/\s+/).map(localName).filter(Boolean);
    const value =
      $(el).attr(syntax.scope) !== undefined ? nestedValue($, el, syntax) : propertyValue($, el);
    if (!value) return;

    for (const name of names) {
      (result[name] ??= []).push(value);
    }
  });

  return result;
}

const isRecipeType = (types: string | undefined) =>
  (types ?? '').split(/\s+/).some((type) => localName(type).toLowerCase() === 'recipe');

/**
 * Returns the Recipe scope's properties from microdata, or from RDFa when the page uses
 * that instead; null when the page has no Recipe item in either syntax.
 */
export function extractRecipeMicrodata(html: string): Record<string, string[]> | null {
  const $ = cheerio.load(html);

  for (const syntax of [MICRODATA, RDFA]) {
    const typeAttribute = syntax === MICRODATA ? 'itemtype' : 'typeof';
    const scope = $(`[${typeAttribute}]`)
      .filter((_, el) => isRecipeType($(el).attr(typeAttribute)))
      .first();
    if (scope.length === 0) continue;

    const props = readScope($, scope, syntax);
    if (Object.keys(props).length > 0) return props;
  }

  return null;
}

export type JsonLdScan = {
  blocks: unknown[];
  /** Non-empty `ld+json` scripts found on the page. */
  total: number;
  /** Scripts that stayed unparseable even after the lenient repair. */
  invalid: number;
};

/** Pulls `application/ld+json` payloads out of a document, counting broken ones. */
export function scanJsonLd(html: string): JsonLdScan {
  const $ = cheerio.load(html);
  const scan: JsonLdScan = { blocks: [], total: 0, invalid: 0 };

  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).text().trim().replace(/^<!\[CDATA\[|\]\]>$/g, '');
    if (!raw) return;
    scan.total += 1;
    const parsed = parseLenientJson(raw);
    if (parsed === undefined) scan.invalid += 1;
    else scan.blocks.push(parsed);
  });

  return scan;
}

/** Pulls `application/ld+json` payloads out of a document. */
export function extractJsonLdBlocks(html: string): unknown[] {
  return scanJsonLd(html).blocks;
}

/**
 * JSON.parse with a second chance for the most common publishing mistakes: raw line
 * breaks/tabs inside strings and trailing commas. Anything still invalid is skipped
 * rather than failing the import.
 */
function parseLenientJson(raw: string): unknown {
  try {
    return JSON.parse(raw);
  } catch {
    // fall through to the repaired attempt
  }

  try {
    return JSON.parse(escapeControlCharsInStrings(raw).replace(/,\s*([}\]])/g, '$1'));
  } catch {
    return undefined;
  }
}

/** Escapes raw control characters inside JSON string literals, leaving structure untouched. */
function escapeControlCharsInStrings(raw: string): string {
  let out = '';
  let inString = false;
  let escaped = false;
  for (const char of raw) {
    if (inString) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === '"') inString = false;
      else if (char < ' ') {
        out += char === '\n' ? '\\n' : char === '\t' ? '\\t' : char === '\r' ? '' : ' ';
        continue;
      }
    } else if (char === '"') {
      inString = true;
    }
    out += char;
  }
  return out;
}
