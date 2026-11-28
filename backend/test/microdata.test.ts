import * as cheerio from 'cheerio';
import { describe, expect, it } from 'vitest';
import {
  blockText,
  extractJsonLdBlocks,
  extractRecipeMicrodata,
  localName,
} from '../src/recipeImport/microdata.js';

const ldScript = (body: string) => `<script type="application/ld+json">${body}</script>`;

describe('localName', () => {
  it.each([
    ['Recipe', 'Recipe'],
    ['  Recipe ', 'Recipe'],
    ['schema:recipeYield', 'recipeYield'],
    ['https://schema.org/Recipe', 'Recipe'],
    ['https://schema.org/Recipe/', 'Recipe'],
    ['http://schema.org/Recipe#', 'Recipe'],
    ['http://schema.org#Recipe', 'Recipe'],
  ])('%j -> %s', (input, expected) => {
    expect(localName(input)).toBe(expected);
  });
});

describe('blockText', () => {
  it('keeps paragraphs and list items as separate lines and drops noise', () => {
    const $ = cheerio.load(`
      <div id="x">
        <script>var ad = 1;</script><style>.a{}</style>
        <ul><li>First   item</li><li><p>Nested para</p></li></ul>
        <p>Second <b>para</b></p>
        <figure>caption</figure>
      </div>`);
    expect(blockText($, $('#x') as any)).toBe('First item\nNested para\nSecond para');
  });

  it('falls back to text with <br> as line breaks when there are no blocks', () => {
    const $ = cheerio.load('<div id="x">Line one<br>Line   two<br><br></div>');
    expect(blockText($, $('#x') as any)).toBe('Line one\nLine two');
  });
});

describe('extractJsonLdBlocks', () => {
  it('parses every valid block and skips empty or broken ones', () => {
    const html = [
      ldScript('{"@type":"Organization"}'),
      ldScript('   '),
      ldScript('{ not json'),
      ldScript('[{"@type":"Recipe"}]'),
      '<script type="text/javascript">{"@type":"Ignored"}</script>',
    ].join('');
    expect(extractJsonLdBlocks(html)).toEqual([{ '@type': 'Organization' }, [{ '@type': 'Recipe' }]]);
  });

  it('unwraps CDATA', () => {
    expect(extractJsonLdBlocks(ldScript('<![CDATA[{"a":1}]]>'))).toEqual([{ a: 1 }]);
  });

  it('repairs raw control characters inside strings and trailing commas', () => {
    const raw = '{"text":"line one\nline\ttwo\r\nend\u0001x","quote":"say \\"hi\\"\nnow","list":[1,2,],}';
    expect(extractJsonLdBlocks(ldScript(raw))).toEqual([
      { text: 'line one\nline\ttwo\nend x', quote: 'say "hi"\nnow', list: [1, 2] },
    ]);
  });
});

describe('extractRecipeMicrodata', () => {
  it('reads properties of the Recipe scope using element-specific value attributes', () => {
    const props = extractRecipeMicrodata(`
      <div itemscope itemtype="http://schema.org/Recipe">
        <h1 itemprop="name">Pierogi</h1>
        <meta itemprop="prepTime" content="PT30M">
        <time itemprop="cookTime" datetime="PT20M">20 min</time>
        <a itemprop="url" href="https://example.com/p">link</a>
        <link itemprop="sameAs" href="https://example.com/same">
        <img itemprop="image" src="/p.jpg">
        <data itemprop="recipeYield" value="4">four</data>
        <span itemprop="recipeCuisine" content="Polish">PL</span>
        <span itemprop="recipeIngredient schema:ingredients">500 g mąki</span>
        <span itemprop="description"></span>
      </div>`);

    expect(props).toEqual({
      name: ['Pierogi'],
      prepTime: ['PT30M'],
      cookTime: ['PT20M'],
      url: ['https://example.com/p'],
      sameAs: ['https://example.com/same'],
      image: ['/p.jpg'],
      recipeYield: ['4'],
      recipeCuisine: ['Polish'],
      recipeIngredient: ['500 g mąki'],
      ingredients: ['500 g mąki'],
    });
  });

  it('falls back to text when the value attribute is empty', () => {
    const props = extractRecipeMicrodata(
      '<div itemscope itemtype="Recipe"><img itemprop="name" src="" alt="x"><a itemprop="description" href="">Tasty</a></div>'
    );
    expect(props).toEqual({ description: ['Tasty'] });
  });

  it('ignores properties owned by nested scopes but reduces nested items to a value', () => {
    const props = extractRecipeMicrodata(`
      <div itemscope itemtype="https://schema.org/Recipe">
        <span itemprop="name">Soup</span>
        <div itemprop="author" itemscope itemtype="https://schema.org/Person">
          <span itemprop="name">Jane</span>
        </div>
        <div itemprop="recipeInstructions" itemscope itemtype="https://schema.org/HowToSection">
          <div itemprop="itemListElement" itemscope itemtype="https://schema.org/HowToStep">
            <span itemprop="text">Boil.</span>
          </div>
          <div itemprop="itemListElement" itemscope itemtype="https://schema.org/HowToStep">
            <span itemprop="text">Serve.</span>
          </div>
        </div>
        <div itemprop="video" itemscope itemtype="https://schema.org/VideoObject">
          <meta itemprop="contentUrl" content="https://cdn/video.mp4">
          <meta itemprop="embedUrl" content="https://www.youtube.com/embed/abc">
        </div>
        <div itemprop="image" itemscope itemtype="https://schema.org/ImageObject">
          <meta itemprop="url" content="https://cdn/img.jpg">
        </div>
      </div>`);

    expect(props).toEqual({
      name: ['Soup'],
      author: ['Jane'],
      recipeInstructions: ['Boil.\nServe.'],
      video: ['https://www.youtube.com/embed/abc'],
      image: ['https://cdn/img.jpg'],
    });
  });

  it('reads RDFa (property/typeof) when there is no microdata', () => {
    const props = extractRecipeMicrodata(`
      <div vocab="http://schema.org/" typeof="schema:Recipe">
        <h1 property="name">Bigos</h1>
        <span property="schema:recipeIngredient">1 kg kapusty</span>
        <div property="publisher" typeof="Organization"><span property="name">Blog</span></div>
      </div>`);
    expect(props).toEqual({
      name: ['Bigos'],
      recipeIngredient: ['1 kg kapusty'],
      publisher: ['Blog'],
    });
  });

  it('moves on to RDFa when the microdata Recipe scope is empty', () => {
    const props = extractRecipeMicrodata(`
      <div itemscope itemtype="Recipe"></div>
      <div typeof="Recipe"><span property="name">Rdfa</span></div>`);
    expect(props).toEqual({ name: ['Rdfa'] });
  });

  it('returns null without a Recipe item', () => {
    expect(
      extractRecipeMicrodata('<div itemscope itemtype="Person"><span itemprop="name">x</span></div>')
    ).toBeNull();
    expect(extractRecipeMicrodata('<p>plain</p>')).toBeNull();
  });
});
