import { describe, expect, it } from 'vitest';
import { extractRecipeFromMarkup } from '../src/recipeImport/htmlHeuristics.js';

const page = (head: string, body: string) => `<html><head>${head}</head><body>${body}</body></html>`;

describe('extractRecipeFromMarkup', () => {
  it('reads title, ingredients, steps, servings and meta tags from CMS markup', () => {
    const html = page(
      '<meta property="og:description" content=" Classic cheesecake "><meta name="twitter:image" content="https://cdn/x.jpg">',
      `<h1>  Sernik
          krakowski </h1>
       <div class="recipe-ingredients-wrapper">
         <ul class="ingredients-list"><li>1 kg twarogu</li><li>4 jajka</li></ul>
       </div>
       <div id="przygotowanie-1"><p>Wymieszaj.</p><p>Piecz 60 minut.</p></div>
       <p>Na 8 porcji</p>`
    );

    expect(extractRecipeFromMarkup(html)).toEqual({
      title: 'Sernik krakowski',
      description: 'Classic cheesecake',
      ingredientLines: ['1 kg twarogu', '4 jajka'],
      instructions: ['Wymieszaj.', 'Piecz 60 minut.'],
      servings: 8,
      imageUrl: 'https://cdn/x.jpg',
    });
  });

  it('picks the matching container with the most lines and skips over-long lines', () => {
    const long = 'x'.repeat(201);
    const html = page(
      '',
      `<h1>Cake</h1>
       <div class="ingredient-note">Only one</div>
       <ul class="Ingredients"><li>a</li><li>b</li><li>${long}</li></ul>`
    );
    expect(extractRecipeFromMarkup(html)?.ingredientLines).toEqual(['a', 'b']);
  });

  it('falls back to og:title and leaves optional fields empty', () => {
    const html = page(
      '<meta property="og:title" content="Soup">',
      '<ul id="ingredients"><li>water</li></ul><p>500 servings</p>'
    );
    expect(extractRecipeFromMarkup(html)).toEqual({
      title: 'Soup',
      description: '',
      ingredientLines: ['water'],
      instructions: [],
      servings: undefined,
      imageUrl: undefined,
    });
  });

  it('returns null without a title', () => {
    expect(extractRecipeFromMarkup(page('', '<ul class="ingredients"><li>a</li></ul>'))).toBeNull();
  });

  it('returns null without an ingredient list', () => {
    expect(extractRecipeFromMarkup(page('', '<h1>Title</h1><p>Text</p>'))).toBeNull();
  });
});
