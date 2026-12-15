import { describe, expect, it, vi } from 'vitest';
import type { RecipeAiProvider } from '../src/recipeAi/provider.js';
import type { AiRecipe } from '../src/recipeAi/recipeSchema.js';
import { buildPagePrompt, createAiRecipeExtractor } from '../src/recipeImport/aiFallback.js';
import { analyzeRecipePage, draftFromAiRecipe, pageImageUrl } from '../src/recipeImport/extract.js';
import { ImportError } from '../src/recipeImport/fetchPage.js';
import { extractPageContent, htmlToText } from '../src/recipeImport/pageContent.js';

const URL = 'https://blog.example/soup';
const story = 'We spent the summer at the lake and this soup was on the table every evening. '.repeat(5);

const articlePage = (extraHead = '') => `<html><head><title>Lake soup | Blog</title>
  <meta name="description" content="A summer soup">
  <meta property="og:image" content="/img/soup.jpg">${extraHead}</head>
  <body>
    <nav><a href="/">Home</a><a href="/about">About</a></nav>
    <article>
      <h1>Lake soup</h1>
      <p>${story}</p>
      <h2>Ingredients</h2>
      <ul><li>1 l water</li><li>2 carrots</li></ul>
      <h2>Method</h2>
      <ol><li>Boil the water.</li><li>Add the carrots.</li></ol>
    </article>
    <footer>Copyright Blog</footer>
    <script>window.tracking = true;</script>
  </body></html>`;

const aiRecipe = (fields: Partial<AiRecipe> = {}): AiRecipe => ({
  isRecipe: true,
  notRecipeReason: null,
  title: 'Lake soup',
  description: 'A summer soup',
  ingredients: ['1 l water', '2 carrots'],
  instructions: ['Boil the water.', 'Add the carrots.'],
  prepTimeMinutes: null,
  cookTimeMinutes: null,
  totalTimeMinutes: 30,
  servings: 4,
  caloriesPerServing: 320,
  tags: ['soup', 'summer'],
  ...fields,
});

function provider(recipe: AiRecipe | Error): RecipeAiProvider & { extractRecipe: ReturnType<typeof vi.fn> } {
  return {
    name: 'fake',
    extractRecipe: vi.fn(async () => {
      if (recipe instanceof Error) throw recipe;
      return { recipe, model: 'fake-1', usage: { inputTokens: 100, outputTokens: 20 } };
    }),
  };
}

describe('htmlToText', () => {
  it('keeps headings, list items and line breaks but drops scripts and navigation', () => {
    expect(
      htmlToText('<nav>Menu</nav><h2>Ingredients</h2><ul><li>1 egg</li><li>salt</li></ul><p>Mix   well.</p><script>x()</script>')
    ).toBe('## Ingredients\n\n• 1 egg\n\n• salt\n\nMix well.');
  });
});

describe('extractPageContent', () => {
  it('reads the article with Readability and leaves out the clutter', () => {
    const content = extractPageContent(articlePage(), URL);

    expect(content).toMatchObject({
      title: 'Lake soup | Blog',
      description: 'A summer soup',
      source: 'readability',
      brokenJsonLd: [],
      likelyClientRendered: false,
      truncated: false,
    });
    expect(content.text).toContain('• 1 l water');
    expect(content.text).toContain('• Boil the water.');
    expect(content.text).not.toContain('Home');
    expect(content.text).not.toContain('tracking');
  });

  it('keeps malformed recipe JSON-LD for the model and ignores unrelated blocks', () => {
    const broken = '<script type="application/ld+json">{"@type":"Recipe","recipeIngredient":["1 l water",]}</script>';
    const other = '<script type="application/ld+json">{"@type":"Article",</script>';

    expect(extractPageContent(articlePage(broken + other), URL).brokenJsonLd).toEqual([
      '{"@type":"Recipe","recipeIngredient":["1 l water",]}',
    ]);
  });

  it('flags an empty JavaScript app shell', () => {
    const content = extractPageContent(
      '<html><head><title>App</title></head><body><div id="__next"></div><script src="/app.js"></script></body></html>',
      URL
    );
    expect(content.likelyClientRendered).toBe(true);
    expect(content.text).toBe('');
  });

  it('truncates very long pages', () => {
    const content = extractPageContent(`<html><body><article><p>${'word '.repeat(6000)}</p></article></body></html>`, URL);
    expect(content.truncated).toBe(true);
    expect(content.text.length).toBe(20_000);
  });
});

describe('draftFromAiRecipe', () => {
  it('parses the ingredient lines like imported structured data', () => {
    expect(draftFromAiRecipe(aiRecipe(), URL, 'https://blog.example/img.jpg')).toEqual({
      title: 'Lake soup',
      description: 'A summer soup',
      ingredients: [
        { name: 'water', amount: 1, unit: 'l' },
        { name: 'carrots', amount: 2, unit: '' },
      ],
      instructions: ['Boil the water.', 'Add the carrots.'],
      prepTime: undefined,
      cookTime: 30,
      servings: 4,
      calories: 320,
      tags: ['soup', 'summer'],
      videoUrl: undefined,
      imageUrl: 'https://blog.example/img.jpg',
      sourceUrl: URL,
    });
  });

  it('strips markup, names untitled recipes and rejects empty answers', () => {
    expect(draftFromAiRecipe(aiRecipe({ title: null, instructions: ['<b>Stir</b>'] }), URL)).toMatchObject({
      title: 'Untitled recipe',
      instructions: ['Stir'],
    });
    expect(draftFromAiRecipe(aiRecipe({ ingredients: [], instructions: [] }), URL)).toBeNull();
  });

  it('resolves the page photo from og:image', () => {
    expect(pageImageUrl(articlePage(), URL)).toBe('https://blog.example/img/soup.jpg');
  });
});

describe('createAiRecipeExtractor', () => {
  it('sends readable text, not HTML, and uses the page photo', async () => {
    const html = articlePage();
    const ai = provider(aiRecipe());

    const result = await createAiRecipeExtractor(ai).extract({ html, url: URL, analysis: analyzeRecipePage(html, URL) });

    const request = ai.extractRecipe.mock.calls[0][0];
    expect(request).toMatchObject({ source: 'web-page', url: URL });
    expect(request.content).toContain('Page title: Lake soup | Blog');
    expect(request.content).toContain('• 2 carrots');
    expect(request.content).not.toMatch(/<\w+/);
    expect(result).toMatchObject({
      draft: { title: 'Lake soup', imageUrl: 'https://blog.example/img/soup.jpg' },
      details: { model: 'fake-1', usage: { inputTokens: 100, outputTokens: 20 }, contentSource: 'readability' },
    });
  });

  it('passes on the reason when the model finds no recipe', async () => {
    const html = articlePage();
    const result = await createAiRecipeExtractor(
      provider(aiRecipe({ isRecipe: false, notRecipeReason: 'Only a story' }))
    ).extract({ html, url: URL, analysis: analyzeRecipePage(html, URL) });

    expect(result).toMatchObject({ draft: null, notRecipeReason: 'Only a story' });
  });

  it('does not call the model for an empty JavaScript app shell', async () => {
    const html = '<html><body><div id="root"></div></body></html>';
    const ai = provider(aiRecipe());

    const failure = await createAiRecipeExtractor(ai)
      .extract({ html, url: URL, analysis: analyzeRecipePage(html, URL) })
      .catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(ImportError);
    expect(failure).toMatchObject({ status: 422, code: 'client_rendered' });
    expect(ai.extractRecipe).not.toHaveBeenCalled();
  });

  it('reports pages with too little text as having no recipe', async () => {
    const html = '<html><body><p>Hello</p></body></html>';
    await expect(
      createAiRecipeExtractor(provider(aiRecipe())).extract({ html, url: URL, analysis: analyzeRecipePage(html, URL) })
    ).rejects.toMatchObject({ code: 'no_recipe_found', details: { reason: 'too_little_content' } });
  });

  it('lets provider errors through for the pipeline to handle', async () => {
    const html = articlePage();
    const outage = new Error('provider down');
    await expect(
      createAiRecipeExtractor(provider(outage)).extract({ html, url: URL, analysis: analyzeRecipePage(html, URL) })
    ).rejects.toBe(outage);
  });
});

describe('buildPagePrompt', () => {
  it('includes incomplete structured data and broken JSON-LD', () => {
    const html = `<html><body><script type="application/ld+json">${JSON.stringify({
      '@type': 'Recipe',
      name: 'Soup',
      recipeIngredient: ['1 l water'],
    })}</script></body></html>`;

    const prompt = buildPagePrompt(
      { text: 'Page body', brokenJsonLd: ['{"@type":"Recipe",'], source: 'body', likelyClientRendered: false, truncated: false },
      analyzeRecipePage(html, URL)
    );

    expect(prompt).toBe(
      [
        'Incomplete structured recipe data published by the page:\nTitle: Soup\nIngredients: water',
        'Malformed JSON-LD recipe data published by the page:\n{"@type":"Recipe",',
        'Page text:\nPage body',
      ].join('\n\n')
    );
  });
});
