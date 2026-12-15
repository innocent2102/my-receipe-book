import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RecipeView, type RecipeViewData } from '@/components/RecipeView';
import { renderWithProviders, tr } from '../utils/render';

const recipe: RecipeViewData = {
  id: 'r1',
  title: 'Tomato soup',
  description: 'Warm and red',
  ingredients: [
    { id: 'i1', name: 'Tomatoes', amount: 500, unit: 'g' },
    { name: 'Salt', amount: 0, unit: '' },
  ],
  instructions: ['Chop', '  ', 'Boil'],
  prepTime: 10,
  cookTime: 25,
  servings: 4,
  tags: ['soup', 'vegan'],
  videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
  sourceUrl: 'https://example.com/soup',
  imageUrl: 'https://example.com/soup.jpg',
};

describe('RecipeView', () => {
  describe('serve with', () => {
    const withLinks: RecipeViewData = {
      id: 'r1',
      title: 'Steak',
      servedWith: [
        { recipeId: 'r2', title: 'Fries' },
        { url: 'https://example.com/sauce', title: 'Pepper sauce' },
      ],
    };

    it('links to the recipe page and opens web links in a new tab', () => {
      renderWithProviders(<RecipeView recipe={withLinks} recipeHref={(id) => `/recipes/${id}`} />);

      expect(screen.getByRole('heading', { name: tr('detail.servedWith') })).toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Fries' })).toHaveAttribute('href', '/recipes/r2');
      const external = screen.getByRole('link', { name: 'Pepper sauce' });
      expect(external).toHaveAttribute('href', 'https://example.com/sauce');
      expect(external).toHaveAttribute('target', '_blank');
      expect(external).toHaveAttribute('rel', expect.stringContaining('noopener'));
    });

    it('shows linked recipes as plain text when they cannot be opened, e.g. on a share link', () => {
      renderWithProviders(<RecipeView recipe={withLinks} />);

      expect(screen.getByText('Fries')).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: 'Fries' })).not.toBeInTheDocument();
      expect(screen.getByRole('link', { name: 'Pepper sauce' })).toBeInTheDocument();
    });

    it('has no section without links', () => {
      renderWithProviders(<RecipeView recipe={{ id: 'r1', title: 'Steak' }} />);
      expect(screen.queryByRole('heading', { name: tr('detail.servedWith') })).not.toBeInTheDocument();
    });
  });

  it('renders the title, description, photo, stats, tags, video and source', () => {
    renderWithProviders(<RecipeView recipe={recipe} actions={<button>Act</button>} />);

    expect(screen.getByRole('heading', { level: 1, name: 'Tomato soup' })).toBeInTheDocument();
    expect(screen.getByText('Warm and red')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Tomato soup' })).toHaveAttribute('src', recipe.imageUrl);
    expect(screen.getByText(tr('detail.minutes', { minutes: 10 }))).toBeInTheDocument();
    expect(screen.getByText(tr('detail.minutes', { minutes: 25 }))).toBeInTheDocument();
    expect(screen.getByText(tr('detail.minutes', { minutes: 35 }))).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('4 servings');
    expect(screen.getByText('#Soup')).toBeInTheDocument();
    expect(screen.getByText('#Vegan')).toBeInTheDocument();
    expect(screen.getByTitle(tr('detail.video'))).toHaveAttribute(
      'src',
      'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'
    );
    expect(screen.getByRole('link', { name: recipe.sourceUrl })).toHaveAttribute('target', '_blank');
    expect(screen.getByRole('button', { name: 'Act' })).toBeInTheDocument();
  });

  it('names the source, and labels a YouTube source as the original video', () => {
    const { unmount } = renderWithProviders(
      <RecipeView recipe={{ id: 'r1', title: 'Soup', sourceUrl: 'https://example.com/soup', sourceName: 'Soup Blog' }} />
    );
    expect(screen.getByRole('link', { name: 'Soup Blog' })).toHaveAttribute('href', 'https://example.com/soup');
    unmount();

    renderWithProviders(
      <RecipeView
        recipe={{ id: 'r1', title: 'Soup', sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', sourceName: 'Chef' }}
      />
    );
    const link = screen.getByRole('link', { name: 'Chef · YouTube' });
    expect(link).toHaveAttribute('href', 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    expect(link).toHaveAttribute('title', tr('recipe.sourceVideoOpen'));
    expect(link.parentElement).toHaveTextContent(`${tr('recipe.sourceVideo')}:`);
  });

  it('lists ingredients with amounts and skips blank steps', () => {
    renderWithProviders(<RecipeView recipe={recipe} />);

    expect(screen.getByText(tr('detail.ingredientCount.other', { count: 2 }))).toBeInTheDocument();
    expect(screen.getByText('500 g')).toBeInTheDocument();
    const salt = screen.getByRole('checkbox', { name: tr('detail.ingredientTickAria', { name: 'Salt' }) });
    expect(within(salt).queryByText(/\d/)).toBeNull();

    expect(screen.getByText(tr('detail.stepCount.other', { count: 2 }))).toBeInTheDocument();
    const steps = screen.getAllByRole('listitem');
    expect(steps.map((step) => step.textContent)).toEqual([
      expect.stringContaining('Chop'),
      expect.stringContaining('Boil'),
    ]);
  });

  it('scales quantities from the saved yield and leaves unmeasured ingredients as written', async () => {
    const user = userEvent.setup();
    const scalableRecipe = {
      ...recipe,
      ingredients: [...recipe.ingredients!, { name: 'Pepper', amount: 0, unit: 'to taste' }],
    };
    const { rerender } = renderWithProviders(<RecipeView recipe={scalableRecipe} />);
    const increase = screen.getByRole('button', { name: tr('detail.increaseServings') });
    const decrease = screen.getByRole('button', { name: tr('detail.decreaseServings') });

    await user.click(increase);
    expect(screen.getByRole('status')).toHaveTextContent('5 servings');
    expect(screen.getByText('625 g')).toBeInTheDocument();
    expect(screen.getByText('to taste')).toBeInTheDocument();

    await user.click(decrease);
    expect(screen.getByText('500 g')).toBeInTheDocument();
    for (let count = 4; count > 1; count--) await user.click(decrease);
    expect(screen.getByRole('status')).toHaveTextContent('1 serving');
    expect(screen.getByText('125 g')).toBeInTheDocument();
    expect(decrease).toBeDisabled();

    rerender(<RecipeView recipe={{ ...scalableRecipe, id: 'r2', servings: 3 }} />);
    expect(screen.getByRole('status')).toHaveTextContent('3 servings');
    await user.click(increase);
    expect(screen.getByText('666.66667 g')).toBeInTheDocument();
  });

  it('shows the original quantities when the recipe has no usable serving count', () => {
    renderWithProviders(<RecipeView recipe={{ ...recipe, servings: undefined }} />);
    expect(screen.queryByRole('button', { name: tr('detail.increaseServings') })).toBeNull();
    expect(screen.getByText('500 g')).toBeInTheDocument();
  });

  it('converts scaled amounts between metric and US units and remembers the choice', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RecipeView recipe={recipe} />);
    const units = within(screen.getByRole('group', { name: tr('units.system.label') }));
    expect(units.getByRole('button', { name: tr('units.system.original') })).toHaveAttribute('aria-pressed', 'true');

    await user.click(units.getByRole('button', { name: tr('units.system.us') }));
    expect(screen.getByText('1 ⅛ lb')).toBeInTheDocument();
    expect(window.localStorage.getItem('recipe-book.measurementSystem')).toBe('us');

    await user.click(screen.getByRole('button', { name: tr('detail.increaseServings') }));
    expect(screen.getByText('1 ⅜ lb')).toBeInTheDocument();

    await user.click(units.getByRole('button', { name: tr('units.system.metric') }));
    expect(screen.getByText('625 g')).toBeInTheDocument();
  });

  it('opens in the remembered measurement system', () => {
    window.localStorage.setItem('recipe-book.measurementSystem', 'metric');
    renderWithProviders(
      <RecipeView recipe={{ id: 'r1', title: 'Pancakes', ingredients: [{ name: 'Milk', amount: 2, unit: 'cups' }] }} />
    );
    expect(screen.getByText('475 ml')).toBeInTheDocument();
  });

  it('has no unit switch when no amount can be converted', () => {
    renderWithProviders(
      <RecipeView
        recipe={{
          id: 'r1',
          title: 'Garlic oil',
          ingredients: [
            { name: 'Garlic', amount: 2, unit: 'cloves' },
            { name: 'Oil', amount: 3, unit: 'tbsp' },
            { name: 'Flour', amount: 0, unit: 'g' },
          ],
        }}
      />
    );
    expect(screen.queryByRole('group', { name: tr('units.system.label') })).not.toBeInTheDocument();
  });

  it('ticks ingredients and steps on and off', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RecipeView recipe={recipe} />);

    const tomatoes = screen.getByRole('checkbox', {
      name: tr('detail.ingredientTickAria', { name: 'Tomatoes' }),
    });
    expect(tomatoes).toHaveAttribute('aria-checked', 'false');
    await user.click(tomatoes);
    expect(tomatoes).toHaveAttribute('aria-checked', 'true');
    await user.click(tomatoes);
    expect(tomatoes).toHaveAttribute('aria-checked', 'false');

    const step2 = screen.getByRole('checkbox', { name: tr('detail.stepDoneAria', { number: 2 }) });
    await user.click(step2);
    expect(step2).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('checkbox', { name: tr('detail.stepDoneAria', { number: 1 }) })).toHaveAttribute(
      'aria-checked',
      'false'
    );
  });

  it('resets ticked items when another recipe is shown', async () => {
    const user = userEvent.setup();
    const { rerender } = renderWithProviders(<RecipeView recipe={recipe} />);
    const name = tr('detail.ingredientTickAria', { name: 'Tomatoes' });
    await user.click(screen.getByRole('checkbox', { name }));
    rerender(<RecipeView recipe={{ ...recipe, id: 'r2' }} />);
    expect(screen.getByRole('checkbox', { name })).toHaveAttribute('aria-checked', 'false');
  });

  it('hides empty sections for a minimal recipe', () => {
    renderWithProviders(<RecipeView recipe={{ id: 'x', title: 'Bare', imageUrl: 'javascript:alert(1)' }} />);
    expect(screen.getByText(tr('detail.noIngredients'))).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
    expect(screen.queryByText(tr('detail.instructions'))).toBeNull();
    expect(screen.queryByTitle(tr('detail.video'))).toBeNull();
    expect(screen.queryByText(tr('detail.stat.total'))).toBeNull();
    expect(screen.queryByRole('button', { name: tr('imageSearch.addPhoto') })).toBeNull();
  });

  it('offers "Add photo" in place of a missing photo when the owner can add one', async () => {
    const user = userEvent.setup();
    const onAddImage = vi.fn();
    const { rerender } = renderWithProviders(
      <RecipeView recipe={{ id: 'x', title: 'Bare' }} onAddImage={onAddImage} />
    );

    await user.click(screen.getByRole('button', { name: tr('imageSearch.addPhoto') }));
    expect(onAddImage).toHaveBeenCalledTimes(1);

    rerender(<RecipeView recipe={recipe} onAddImage={onAddImage} />);
    expect(screen.queryByRole('button', { name: tr('imageSearch.addPhoto') })).toBeNull();
  });

  it('shows the YouTube thumbnail as the photo when the recipe has none', () => {
    renderWithProviders(
      <RecipeView recipe={{ ...recipe, imageUrl: undefined }} onAddImage={vi.fn()} />
    );
    expect(screen.getByRole('img', { name: 'Tomato soup' })).toHaveAttribute(
      'src',
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    );
    expect(screen.queryByRole('button', { name: tr('imageSearch.addPhoto') })).toBeNull();
  });

  it('shows the total time when only one of the times is known', () => {
    renderWithProviders(<RecipeView recipe={{ id: 'x', title: 'Quick', cookTime: 5 }} />);
    expect(screen.getAllByText(tr('detail.minutes', { minutes: 5 }))).toHaveLength(2);
    expect(screen.queryByText(tr('detail.stat.prep'))).toBeNull();
  });

  it('shows the calories per serving only when asked to', () => {
    const recipe = { id: 'x', title: 'Soup', calories: 420 };
    const { rerender } = renderWithProviders(<RecipeView recipe={recipe} />);
    expect(screen.queryByText(tr('detail.stat.calories'))).toBeNull();

    rerender(<RecipeView recipe={recipe} showCalories />);
    expect(screen.getByText(tr('detail.stat.calories'))).toBeInTheDocument();
    expect(screen.getByText(tr('calories.perServing', { count: 420 }))).toBeInTheDocument();
  });
});
