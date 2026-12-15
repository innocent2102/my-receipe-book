import { describe, expect, it } from 'vitest';
import {
  analyzeRecipePage,
  assessDraft,
  extractRecipeDraft,
  noRecipeFound,
} from '../src/recipeImport/extract.js';
import { ImportError } from '../src/recipeImport/fetchPage.js';

const SOURCE = 'https://example.com/recipes/pancakes';

const ld = (data: unknown) =>
  `<script type="application/ld+json">${typeof data === 'string' ? data : JSON.stringify(data)}</script>`;

const html = (...parts: string[]) => `<html><head></head><body>${parts.join('')}</body></html>`;

/** Minimal valid JSON-LD recipe; override any field. */
const recipe = (fields: Record<string, unknown> = {}) => ({
  '@type': 'Recipe',
  name: 'Pancakes',
  recipeIngredient: ['200 g flour'],
  ...fields,
});

const draftOf = (fields: Record<string, unknown>) =>
  extractRecipeDraft(html(ld(recipe(fields))), SOURCE);

describe('extractRecipeDraft - JSON-LD', () => {
  it('maps a full Recipe node to a draft', () => {
    const draft = draftOf({
      description: '<p>Fluffy &amp; light &#39;n&#x41; &bogus;</p>',
      recipeIngredient: ['200 g flour', '2 eggs', ''],
      recipeInstructions: [
        { '@type': 'HowToStep', text: 'Mix.' },
        { '@type': 'HowToStep', text: '<b>Fry</b>   well.' },
      ],
      prepTime: 'PT10M',
      cookTime: 'PT1H30M',
      recipeYield: '4 servings',
      keywords: 'breakfast, sweet',
      image: '/img/p.jpg',
      video: { '@type': 'VideoObject', embedUrl: 'https://www.youtube.com/embed/abc' },
    });

    expect(draft).toEqual({
      title: 'Pancakes',
      description: "Fluffy & light 'nA &bogus;",
      ingredients: [
        { name: 'flour', amount: 200, unit: 'g' },
        { name: 'eggs', amount: 2, unit: '' },
      ],
      instructions: ['Mix.', 'Fry well.'],
      prepTime: 10,
      cookTime: 90,
      servings: 4,
      tags: ['breakfast', 'sweet'],
      videoUrl: 'https://www.youtube.com/embed/abc',
      imageUrl: 'https://example.com/img/p.jpg',
      sourceUrl: SOURCE,
    });
  });

  it('leaves optional fields undefined when absent', () => {
    expect(draftOf({})).toEqual({
      title: 'Pancakes',
      description: undefined,
      ingredients: [{ name: 'flour', amount: 200, unit: 'g' }],
      instructions: [],
      prepTime: undefined,
      cookTime: undefined,
      servings: undefined,
      tags: undefined,
      videoUrl: undefined,
      imageUrl: undefined,
      sourceUrl: SOURCE,
    });
  });

  describe('locating the Recipe node', () => {
    it.each([
      ['@graph', { '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, recipe()] }],
      ['top-level array', [{ '@type': 'Organization' }, recipe()]],
      ['@type array', recipe({ '@type': ['NewsArticle', 'Recipe'] })],
      ['full URL @type', recipe({ '@type': 'http://schema.org/Recipe' })],
      ['prefixed @type', recipe({ '@type': 'schema:Recipe' })],
      ['lower-case @type', recipe({ '@type': 'recipe' })],
      ['mainEntity', { '@type': 'WebPage', mainEntity: recipe() }],
      ['mainEntityOfPage', { '@type': 'Article', mainEntityOfPage: recipe() }],
      [
        'ListItem.item',
        { '@type': 'ItemList', itemListElement: [{ '@type': 'ListItem', item: recipe() }] },
      ],
    ])('finds it via %s', (_label, data) => {
      expect(extractRecipeDraft(html(ld(data)), SOURCE)?.title).toBe('Pancakes');
    });

    it('scans later blocks when earlier ones contain no recipe', () => {
      const page = html(ld({ '@type': 'Organization' }), ld('{broken'), ld(recipe()));
      expect(extractRecipeDraft(page, SOURCE)?.title).toBe('Pancakes');
    });

    it('stops searching beyond a reasonable nesting depth', () => {
      let data: unknown = recipe();
      for (let i = 0; i < 8; i += 1) data = [data];
      expect(extractRecipeDraft(html(ld(data)), SOURCE)).toBeNull();
    });

    it('uses headline when name is missing', () => {
      expect(draftOf({ name: undefined, headline: 'Headline title' })?.title).toBe('Headline title');
    });
  });

  it('repairs raw newlines and trailing commas in published JSON', () => {
    const raw = '{"@type":"Recipe","name":"Soup","recipeIngredient":["1 l water",],"recipeInstructions":"Boil water.\nAdd salt.",}';
    const draft = extractRecipeDraft(html(ld(raw)), SOURCE);
    expect(draft?.ingredients).toEqual([{ name: 'water', amount: 1, unit: 'l' }]);
    expect(draft?.instructions).toEqual(['Boil water.', 'Add salt.']);
  });

  it('also reads the legacy "ingredients" property', () => {
    expect(draftOf({ ingredients: ['1 egg'] })?.ingredients).toEqual([
      { name: 'flour', amount: 200, unit: 'g' },
      { name: 'egg', amount: 1, unit: '' },
    ]);
  });

  describe('instructions', () => {
    it('flattens HowToSections, prefixing the section name to its first step', () => {
      const draft = draftOf({
        recipeInstructions: [
          {
            '@type': 'HowToSection',
            name: 'For the sauce:',
            itemListElement: [
              { '@type': 'HowToStep', text: 'Melt butter.' },
              { '@type': 'HowToStep', text: 'Stir.' },
            ],
          },
          { '@type': 'HowToSection', name: 'Pasta', itemListElement: [{ text: 'Boil.' }] },
          { '@type': 'HowToSection', name: 'Empty', itemListElement: [] },
          { '@type': 'ItemList', name: 'Not a heading', itemListElement: ['Plain step'] },
        ],
      });
      expect(draft?.instructions).toEqual([
        'For the sauce: Melt butter.',
        'Stir.',
        'Pasta: Boil.',
        'Plain step',
      ]);
    });

    it('falls back from text to name to description and skips empty steps', () => {
      const draft = draftOf({
        recipeInstructions: [{ name: 'Whisk' }, { description: 'Rest' }, {}, 42, 'Bake\n\nCool'],
      });
      expect(draft?.instructions).toEqual(['Whisk', 'Rest', 'Bake', 'Cool']);
    });

    it('caps the number of steps at 100', () => {
      const steps = Array.from({ length: 120 }, (_, i) => `Step ${i}`);
      expect(draftOf({ recipeInstructions: steps })?.instructions).toHaveLength(100);
    });

    it('builds a draft from instructions alone', () => {
      const draft = draftOf({ recipeIngredient: undefined, recipeInstructions: 'Just do it' });
      expect(draft?.ingredients).toEqual([]);
      expect(draft?.instructions).toEqual(['Just do it']);
    });
  });

  describe('durations', () => {
    it.each([
      ['PT45M', 45],
      ['PT1H30M', 90],
      ['PT1.5H', 90],
      ['PT0,5H', 30],
      ['P1W', 7 * 24 * 60],
      ['P1DT2H', 26 * 60],
      ['PT90S', 2],
      ['pt20m', 20],
      ['30', 30],
      [12.4, 12],
      ['PT0M', undefined],
      ['soon', undefined],
      ['-5', undefined],
      [null, undefined],
    ])('cookTime %j -> %j minutes', (value, minutes) => {
      expect(draftOf({ cookTime: value })?.cookTime).toBe(minutes);
    });

    it('records a total-only time as cook time', () => {
      expect(draftOf({ totalTime: 'PT45M' })).toMatchObject({ prepTime: undefined, cookTime: 45 });
    });

    it('ignores the total time when a prep time is known', () => {
      expect(draftOf({ prepTime: 'PT10M', totalTime: 'PT45M' })).toMatchObject({
        prepTime: 10,
        cookTime: undefined,
      });
    });
  });

  describe('servings', () => {
    it.each([
      ['4 servings', 4],
      ['Serves 6', 6],
      [8, 8],
      [['', '2 people'], 2],
      [['0', '3'], 3],
      ['5000', undefined],
      ['a few', undefined],
    ])('recipeYield %j -> %j', (value, servings) => {
      expect(draftOf({ recipeYield: value })?.servings).toBe(servings);
    });
  });

  describe('calories', () => {
    it.each([
      [{ '@type': 'NutritionInformation', calories: '240 kcal' }, 240],
      [{ calories: '1 004 kJ' }, 240],
      [{ calories: 312.4 }, 312],
      [[{ servingSize: '1' }, { calories: '180 calories' }], 180],
      [{ calories: '0 kcal' }, undefined],
      [{ calories: 'lots' }, undefined],
      ['240 kcal', undefined],
    ])('nutrition %j -> %j', (nutrition, calories) => {
      expect(draftOf({ nutrition })?.calories).toBe(calories);
    });
  });

  describe('tags', () => {
    it('collects category, cuisine and keywords from strings, comma lists and objects', () => {
      const draft = draftOf({
        recipeCategory: ['Dessert', { '@type': 'DefinedTerm', name: 'Cake' }],
        recipeCuisine: { termCode: 'PL' },
        keywords: [{ '@value': 'easy' }, 'quick, cheap, Dessert', `${'x'.repeat(41)}`, null],
      });
      expect(draft?.tags).toEqual(['Dessert', 'Cake', 'PL', 'easy', 'quick', 'cheap']);
    });

    it('keeps at most 8 tags', () => {
      expect(draftOf({ keywords: 'a,b,c,d,e,f,g,h,i,j', recipeCuisine: 'k' })?.tags).toEqual([
        'k',
        'a',
        'b',
        'c',
        'd',
        'e',
        'f',
        'g',
      ]);
    });

    it('stops at 8 tags across several entries', () => {
      const keywords = Array.from({ length: 10 }, (_, i) => `tag${i}`);
      expect(draftOf({ keywords })?.tags).toHaveLength(8);
    });
  });

  describe('image', () => {
    it.each([
      ['string', 'https://cdn.example.com/a.jpg', 'https://cdn.example.com/a.jpg'],
      ['relative path', 'img/a.jpg', 'https://example.com/recipes/img/a.jpg'],
      ['encoded entities', 'https://cdn/a.jpg?w=1&amp;h=2', 'https://cdn/a.jpg?w=1&h=2'],
      ['ImageObject url', { '@type': 'ImageObject', url: 'https://cdn/b.jpg' }, 'https://cdn/b.jpg'],
      ['ImageObject contentUrl', { contentUrl: 'https://cdn/c.jpg' }, 'https://cdn/c.jpg'],
      ['ImageObject @id', { '@id': 'https://cdn/d.jpg' }, 'https://cdn/d.jpg'],
      [
        'array skipping unusable entries',
        ['', { url: 42 }, 'javascript:alert(1)', 'http://[bad', 'https://cdn/e.jpg'],
        'https://cdn/e.jpg',
      ],
    ])('accepts %s', (_label, image, expected) => {
      expect(draftOf({ image })?.imageUrl).toBe(expected);
    });

    it('falls back to thumbnailUrl', () => {
      expect(draftOf({ thumbnailUrl: 'https://cdn/t.jpg' })?.imageUrl).toBe('https://cdn/t.jpg');
    });

    it('falls back to the Open Graph image', () => {
      const page = `<html><head><meta property="og:image" content="/og.jpg"></head><body>${ld(recipe())}</body></html>`;
      expect(extractRecipeDraft(page, SOURCE)?.imageUrl).toBe('https://example.com/og.jpg');
    });

    it('prefers the structured image over Open Graph', () => {
      const page = `<meta name="twitter:image" content="https://cdn/og.jpg">${ld(recipe({ image: 'https://cdn/r.jpg' }))}`;
      expect(extractRecipeDraft(page, SOURCE)?.imageUrl).toBe('https://cdn/r.jpg');
    });
  });

  describe('video', () => {
    it.each([
      ['YouTube string', 'https://youtu.be/xyz', 'https://youtu.be/xyz'],
      ['non-YouTube string', 'https://vimeo.com/1', undefined],
      [
        'VideoObject contentUrl',
        { '@type': 'VideoObject', embedUrl: 'https://player.example/1', contentUrl: 'https://www.youtube.com/watch?v=1' },
        'https://www.youtube.com/watch?v=1',
      ],
      ['array', [42, { url: ' https://youtube.com/watch?v=2 ' }], 'https://youtube.com/watch?v=2'],
    ])('%s', (_label, video, expected) => {
      expect(draftOf({ video })?.videoUrl).toBe(expected);
    });
  });

  it('falls through when the Recipe node has no title', () => {
    expect(draftOf({ name: '  ' })).toBeNull();
  });

  it('falls through when the Recipe node has neither ingredients nor steps', () => {
    expect(draftOf({ recipeIngredient: [] })).toBeNull();
  });
});

describe('extractRecipeDraft - microdata', () => {
  it('builds a draft from itemprop markup', () => {
    const page = html(`
      <div itemscope itemtype="http://schema.org/Recipe">
        <h1 itemprop="name">Pierogi</h1>
        <p itemprop="description">Polish dumplings</p>
        <meta itemprop="prepTime" content="PT30M">
        <meta itemprop="totalTime" content="PT1H">
        <span itemprop="recipeYield">4 porcje</span>
        <span itemprop="recipeCategory">Obiad</span>
        <span itemprop="keywords">pierogi, ciasto</span>
        <ul>
          <li itemprop="recipeIngredient">500 g mąki</li>
          <li itemprop="recipeIngredient">1 szklanka wody</li>
        </ul>
        <div itemprop="recipeInstructions">
          <p>500 g mąki</p>
          <p>Zagnieć ciasto.</p>
          <p>Ugotuj.</p>
        </div>
        <img itemprop="image" src="/p.jpg">
        <div itemprop="video" itemscope itemtype="VideoObject">
          <meta itemprop="embedUrl" content="https://www.youtube.com/embed/x">
        </div>
      </div>`);

    expect(extractRecipeDraft(page, SOURCE)).toEqual({
      title: 'Pierogi',
      description: 'Polish dumplings',
      ingredients: [
        { name: 'mąki', amount: 500, unit: 'g' },
        { name: 'wody', amount: 1, unit: 'szklanka' },
      ],
      instructions: ['Zagnieć ciasto.', 'Ugotuj.'],
      prepTime: 30,
      cookTime: undefined,
      servings: 4,
      tags: ['Obiad', 'pierogi', 'ciasto'],
      videoUrl: 'https://www.youtube.com/embed/x',
      imageUrl: 'https://example.com/p.jpg',
      sourceUrl: SOURCE,
    });
  });

  it('reads the calories of a nested NutritionInformation', () => {
    const page = html(`
      <div itemscope itemtype="https://schema.org/Recipe">
        <span itemprop="name">Soup</span>
        <span itemprop="recipeIngredient">1 l water</span>
        <div itemprop="nutrition" itemscope itemtype="NutritionInformation">
          <span itemprop="fatContent">3 g</span>
          <span itemprop="calories">150 kcal</span>
        </div>
      </div>`);
    expect(extractRecipeDraft(page, SOURCE)?.calories).toBe(150);
  });

  it('uses each of several recipeInstructions items as steps', () => {
    const page = html(`
      <div itemscope itemtype="https://schema.org/Recipe">
        <span itemprop="name">Soup</span>
        <span itemprop="ingredients">1 l water</span>
        <meta itemprop="totalTime" content="PT20M">
        <li itemprop="recipeInstructions" itemscope itemtype="HowToStep"><span itemprop="text">Boil.</span></li>
        <li itemprop="recipeInstructions">Season.<br>Serve.</li>
      </div>`);
    const draft = extractRecipeDraft(page, SOURCE);
    expect(draft?.ingredients).toEqual([{ name: 'water', amount: 1, unit: 'l' }]);
    expect(draft?.instructions).toEqual(['Boil.', 'Season.', 'Serve.']);
    expect(draft?.cookTime).toBe(20);
  });

  it('builds a draft from RDFa markup', () => {
    const page = html(`
      <div vocab="http://schema.org/" typeof="Recipe">
        <h1 property="name">Bigos</h1>
        <span property="recipeIngredient">1 kg kapusty</span>
        <div property="recipeInstructions">Gotuj długo.</div>
      </div>`);
    expect(extractRecipeDraft(page, SOURCE)).toMatchObject({
      title: 'Bigos',
      ingredients: [{ name: 'kapusty', amount: 1, unit: 'kg' }],
      instructions: ['Gotuj długo.'],
    });
  });

  it('is skipped when the microdata recipe has no name', () => {
    const page = html('<div itemscope itemtype="Recipe"><span itemprop="recipeIngredient">1 egg</span></div>');
    expect(extractRecipeDraft(page, SOURCE)).toBeNull();
  });

  it('is only used when JSON-LD yields nothing', () => {
    const page = html(
      ld(recipe({ name: 'From JSON-LD' })),
      '<div itemscope itemtype="Recipe"><span itemprop="name">From microdata</span><span itemprop="recipeIngredient">1 egg</span></div>'
    );
    expect(extractRecipeDraft(page, SOURCE)?.title).toBe('From JSON-LD');
  });
});

describe('extractRecipeDraft - markup heuristics', () => {
  it('builds a draft from the page markup when there is no structured data', () => {
    const page = `<html><head><meta property="og:image" content="/hero.jpg"><meta name="description" content="Grandma's"></head><body>
      <h1>Sernik</h1>
      <ul class="skladniki"><li>1 kg twarogu</li><li>4 jajka</li></ul>
      <div class="instructions"><p>Wymieszaj.</p></div>
      <p>6 porcji</p>
    </body></html>`;

    expect(extractRecipeDraft(page, SOURCE)).toEqual({
      title: 'Sernik',
      description: "Grandma's",
      ingredients: [
        { name: 'twarogu', amount: 1, unit: 'kg' },
        { name: 'jajka', amount: 4, unit: '' },
      ],
      instructions: ['Wymieszaj.'],
      prepTime: undefined,
      cookTime: undefined,
      servings: 6,
      tags: undefined,
      videoUrl: undefined,
      imageUrl: 'https://example.com/hero.jpg',
      sourceUrl: SOURCE,
    });
  });

  it.each([
    ['<p>350 kcal / porcja</p>', 350],
    ['<p>Per serving: 420 kcal</p>', 420],
    ['<p>Cały sernik ma 3200 kcal</p>', undefined],
  ])('reads calories per serving from %s', (text, calories) => {
    const page = html('<h1>Sernik</h1><ul class="skladniki"><li>1 kg twarogu</li></ul>', text);
    expect(extractRecipeDraft(page, SOURCE)?.calories).toBe(calories);
  });

  it('returns null when nothing on the page looks like a recipe', () => {
    expect(extractRecipeDraft(html('<h1>About us</h1><p>Hello</p>'), SOURCE)).toBeNull();
  });
});

describe('noRecipeFound', () => {
  it('is a 422 ImportError', () => {
    const error = noRecipeFound();
    expect(error).toBeInstanceOf(ImportError);
    expect(error).toMatchObject({ status: 422, code: 'no_recipe_found', name: 'ImportError' });
  });
});

describe('analyzeRecipePage - diagnostics', () => {
  const reasons = (page: string) =>
    analyzeRecipePage(page, SOURCE).attempts.map(({ method, reason }) => [method, reason]);

  it('says why the JSON-LD recipe was unusable before falling back', () => {
    const analysis = analyzeRecipePage(
      html(
        ld(recipe({ name: '', recipeIngredient: [] })),
        '<div itemscope itemtype="https://schema.org/Recipe"><span itemprop="name">Soup</span>',
        '<span itemprop="recipeIngredient">1 l water</span></div>'
      ),
      SOURCE
    );

    expect(analysis.method).toBe('microdata');
    expect(analysis.draft?.title).toBe('Soup');
    expect(analysis.attempts).toEqual([
      {
        method: 'json-ld',
        outcome: 'rejected',
        reason: 'missing_title',
        details: { fields: ['@type', 'name', 'recipeIngredient'] },
      },
      { method: 'microdata', outcome: 'succeeded' },
    ]);
  });

  it('reports a recipe without ingredients or steps', () => {
    expect(reasons(html(ld(recipe({ recipeIngredient: [] }))))[0]).toEqual([
      'json-ld',
      'no_ingredients_or_instructions',
    ]);
    expect(analyzeRecipePage(html(ld(recipe({ recipeIngredient: [] }))), SOURCE).attempts[0].details).toEqual({
      title: 'Pancakes',
      ingredientLines: 0,
      instructions: 0,
    });
  });

  it('reports a microdata recipe without a name', () => {
    const page = html('<div itemscope itemtype="https://schema.org/Recipe"><span itemprop="recipeIngredient">1 egg</span></div>');
    expect(analyzeRecipePage(page, SOURCE).attempts[1]).toEqual({
      method: 'microdata',
      outcome: 'rejected',
      reason: 'missing_title',
      details: { fields: ['recipeIngredient'] },
    });
  });

  it('describes the page and where the image came from', () => {
    const analysis = analyzeRecipePage(
      `<html lang="en-GB"><head><title> Best &amp; easy </title></head><body>${ld(recipe({ image: '/p.jpg' }))}</body></html>`,
      SOURCE
    );
    expect(analysis.imageSource).toBe('structured');
    expect(analysis.page).toEqual({
      htmlBytes: expect.any(Number),
      title: 'Best & easy',
      lang: 'en-GB',
      jsonLdBlocks: 1,
      invalidJsonLdBlocks: 0,
      schemaTypes: ['Recipe'],
      hasOpenGraphImage: false,
    });
  });

  it('caps the number of schema types it lists', () => {
    const types = Array.from({ length: 30 }, (_, i) => ({ '@type': `Type${i}` }));
    expect(analyzeRecipePage(html(ld(types)), SOURCE).page.schemaTypes).toHaveLength(20);
  });
});

describe('assessDraft', () => {
  it('lists missing fields and ingredients the parser could not quantify', () => {
    expect(
      assessDraft({
        title: 'Salad',
        ingredients: [
          { name: 'lettuce', amount: 1, unit: '' },
          { name: 'olive oil to taste', amount: 0, unit: '' },
        ],
        instructions: [],
        sourceUrl: SOURCE,
      })
    ).toEqual({
      ingredientCount: 2,
      instructionCount: 0,
      ingredientsWithoutQuantity: 1,
      ingredientsWithoutQuantitySample: ['olive oil to taste'],
      missingFields: ['description', 'time', 'servings', 'imageUrl', 'tags', 'instructions'],
    });
  });

  it('reports nothing missing for a complete draft', () => {
    expect(
      assessDraft({
        title: 'Full',
        description: 'd',
        ingredients: [{ name: 'egg', amount: 2, unit: '' }],
        instructions: ['Cook'],
        cookTime: 5,
        servings: 1,
        imageUrl: 'https://example.com/i.jpg',
        tags: ['quick'],
        sourceUrl: SOURCE,
      }).missingFields
    ).toEqual([]);
  });
});

describe('source name', () => {
  it('takes the publisher of a JSON-LD recipe', () => {
    expect(draftOf({ publisher: { '@type': 'Organization', name: ' Kitchen  Stories ' } })?.sourceName).toBe(
      'Kitchen Stories'
    );
  });

  it("falls back to the page's og:site_name", () => {
    const page = html(ld(recipe())).replace(
      '<head></head>',
      '<head><meta property="og:site_name" content="Ana &amp; Co"></head>'
    );
    expect(extractRecipeDraft(page, SOURCE)?.sourceName).toBe('Ana & Co');
  });
});