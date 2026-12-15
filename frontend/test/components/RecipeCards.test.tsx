import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { RecipeCards, ingredientNames, type RecipeSummary } from '@/components/RecipeCards';
import { RecipeThumbnail } from '@/components/RecipeThumbnail';
import { renderWithProviders, tr } from '../utils/render';

const recipes: RecipeSummary[] = [
  {
    id: 'r1',
    title: 'Pancakes',
    description: 'Fluffy',
    ingredients: [{ name: ' Flour ' }, { name: '' }, { name: 'Milk' }, {}],
    prepTime: 5,
    cookTime: 10,
    servings: 2,
    tags: ['breakfast', 'sweet', 'quick', 'fourth'],
  },
  {
    id: 'r2',
    title: 'Salad',
    imageUrl: 'https://example.com/salad.jpg',
    tags: ['fresh'],
    servings: 1,
  },
];

describe('ingredientNames', () => {
  it('joins trimmed non-empty names', () => {
    expect(ingredientNames(recipes[0])).toBe('Flour, Milk');
    expect(ingredientNames({ id: 'x', title: 'x' })).toBe('');
  });
});

describe('RecipeCards', () => {
  it('sizes cards to their content on phones, evens out each row in columns and shows three description lines', () => {
    renderWithProviders(<RecipeCards recipes={recipes} onOpen={vi.fn()} renderActions={() => null} />);

    const [card] = screen.getAllByRole('article');
    const grid = card.parentElement!;
    expect(grid).not.toHaveStyle({ gridAutoRows: '1fr' });
    // jsdom applies every media query, so check the generated rules per breakpoint instead.
    const gridClass = [...grid.classList].find((name) => name.startsWith('css-'))!;
    const css = [...document.querySelectorAll('style')].map((style) => style.textContent).join('');
    const ruleAt = (minWidth: number, value: string) =>
      new RegExp(`@media \\(min-width:${minWidth}px\\)\\{\\.${gridClass}\\{[^}]*align-items:${value}`);
    expect(css).toMatch(ruleAt(0, 'start'));
    expect(css).toMatch(ruleAt(600, 'stretch'));
    expect(card).not.toHaveStyle({ height: '100%' });
    expect(screen.getByText('Fluffy')).toHaveStyle({ WebkitLineClamp: '3' });
  });

  it('shows the full description in a tooltip on hover', async () => {
    const user = userEvent.setup();
    renderWithProviders(<RecipeCards recipes={recipes} onOpen={vi.fn()} renderActions={() => null} />);

    await user.hover(screen.getByText('Fluffy'));

    expect(await screen.findByRole('tooltip')).toHaveTextContent('Fluffy');
  });

  it('filters by a tag when its chip is clicked, without opening the recipe', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onTagClick = vi.fn();
    const { rerender } = renderWithProviders(
      <RecipeCards recipes={recipes} onOpen={onOpen} renderActions={() => null} onTagClick={onTagClick} />
    );

    await user.click(screen.getByRole('button', { name: tr('recipes.tagFilter.showAria', { tag: 'Sweet' }) }));
    expect(onTagClick).toHaveBeenCalledWith('sweet');
    expect(onOpen).not.toHaveBeenCalled();

    // In selection mode tags are plain labels.
    rerender(
      <RecipeCards recipes={recipes} onOpen={onOpen} renderActions={() => null} onTagClick={onTagClick} onToggleSelect={vi.fn()} />
    );
    expect(screen.queryByRole('button', { name: tr('recipes.tagFilter.showAria', { tag: 'Sweet' }) })).toBeNull();
    expect(screen.getByText('Sweet')).toBeInTheDocument();
  });

  it('renders one card per recipe with its details', () => {
    renderWithProviders(
      <RecipeCards recipes={recipes} onOpen={vi.fn()} renderActions={(r) => <button>{`Delete ${r.title}`}</button>} />
    );

    expect(screen.getAllByRole('article')).toHaveLength(2);
    expect(screen.getByRole('heading', { name: 'Pancakes' })).toBeInTheDocument();
    expect(screen.getByText('Fluffy')).toBeInTheDocument();
    expect(screen.queryByText('Flour, Milk')).toBeNull();
    expect(screen.getByText(tr('recipes.chip.time', { minutes: 15 }))).toBeInTheDocument();
    expect(screen.getByText(tr('recipes.chip.portions', { count: 2 }))).toBeInTheDocument();
    expect(screen.getByText('Quick')).toBeInTheDocument();
    expect(screen.queryByText('fourth')).toBeNull();
    expect(screen.getByRole('img', { name: 'Salad' })).toHaveAttribute('src', recipes[1].imageUrl);
    expect(screen.getByText('Fresh')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Salad' })).toBeInTheDocument();
  });

  it('describes prep and cook time in the time chip title', () => {
    renderWithProviders(<RecipeCards recipes={[recipes[0]]} onOpen={vi.fn()} renderActions={() => null} />);
    expect(
      screen.getByTitle(
        `${tr('recipes.chip.prep', { minutes: 5 })} · ${tr('recipes.chip.cook', { minutes: 10 })}`
      )
    ).toBeInTheDocument();
  });

  it('opens a recipe when its card is clicked, but not from its actions', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onAction = vi.fn();
    renderWithProviders(
      <RecipeCards
        recipes={recipes}
        onOpen={onOpen}
        renderActions={(r) => <button onClick={() => onAction(r.id)}>{`Act ${r.id}`}</button>}
      />
    );

    await user.click(screen.getByRole('heading', { name: 'Salad' }));
    expect(onOpen).toHaveBeenCalledWith(recipes[1]);

    await user.click(screen.getByRole('button', { name: 'Act r1' }));
    expect(onAction).toHaveBeenCalledWith('r1');
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it('gives a recipe without a photo a placeholder cover with its tags and badges', () => {
    renderWithProviders(<RecipeCards recipes={recipes} onOpen={vi.fn()} renderActions={() => null} />);

    const [pancakes, salad] = screen.getAllByRole('article');
    const placeholder = within(pancakes).getByTestId('recipe-cover-placeholder');
    expect(within(pancakes).queryByRole('img', { name: 'Pancakes' })).toBeNull();
    // The badges sit on the placeholder exactly like on a photo; tags are laid over the same cover.
    const cover = placeholder.parentElement as HTMLElement;
    expect(within(pancakes).getByText('Breakfast')).toBeInTheDocument();
    expect(within(cover).getByText(tr('recipes.chip.time', { minutes: 15 }))).toBeInTheDocument();
    expect(within(salad).queryByTestId('recipe-cover-placeholder')).toBeNull();
    expect(within(salad).getByRole('img', { name: 'Salad' }).parentElement?.className).toBe(cover.className);
  });

  it('offers "Add photo" on cards without a photo, without opening the recipe', async () => {
    const user = userEvent.setup();
    const onOpen = vi.fn();
    const onAddImage = vi.fn();
    renderWithProviders(
      <RecipeCards recipes={recipes} onOpen={onOpen} renderActions={() => null} onAddImage={onAddImage} />
    );

    const [pancakes, salad] = screen.getAllByRole('article');
    expect(within(salad).queryByRole('button', { name: tr('imageSearch.addPhotoFor', { title: 'Salad' }) })).toBeNull();
    await user.click(within(pancakes).getByRole('button', { name: tr('imageSearch.addPhotoFor', { title: 'Pancakes' }) }));

    expect(onAddImage).toHaveBeenCalledWith(recipes[0]);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('uses the YouTube thumbnail as the cover of a recipe without a photo', () => {
    renderWithProviders(
      <RecipeCards
        recipes={[{ id: 'v', title: 'Ramen', videoUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }]}
        onOpen={vi.fn()}
        renderActions={() => null}
        onAddImage={vi.fn()}
      />
    );

    expect(screen.getByRole('img', { name: 'Ramen' })).toHaveAttribute(
      'src',
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    );
    expect(screen.queryByTestId('recipe-cover-placeholder')).toBeNull();
    expect(screen.queryByRole('button', { name: tr('imageSearch.addPhotoFor', { title: 'Ramen' }) })).toBeNull();
  });

  it('hides "Add photo" in selection mode', () => {
    renderWithProviders(
      <RecipeCards
        recipes={recipes}
        onOpen={vi.fn()}
        renderActions={() => null}
        onAddImage={vi.fn()}
        onToggleSelect={vi.fn()}
        selectedIds={new Set()}
      />
    );
    expect(screen.queryByRole('button', { name: tr('imageSearch.addPhotoFor', { title: 'Pancakes' }) })).toBeNull();
  });
});

describe('RecipeThumbnail', () => {
  it('shows the photo for a displayable url', () => {
    renderWithProviders(<RecipeThumbnail imageUrl="/api/images/1" alt="Soup" />);
    expect(screen.getByRole('img', { name: 'Soup' })).toHaveAttribute('src', '/api/images/1');
  });

  it('falls back to the YouTube thumbnail when there is no photo', () => {
    renderWithProviders(<RecipeThumbnail videoUrl="https://youtu.be/dQw4w9WgXcQ" alt="Soup" />);
    expect(screen.getByRole('img', { name: 'Soup' })).toHaveAttribute(
      'src',
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    );
  });

  it.each([undefined, '', 'javascript:alert(1)', 'not a url'])('falls back to a placeholder for %s', (url) => {
    const { container } = renderWithProviders(<RecipeThumbnail imageUrl={url} alt="Soup" />);
    expect(screen.queryByRole('img', { name: 'Soup' })).toBeNull();
    expect(container.querySelector('svg[data-testid="RestaurantIcon"]')).not.toBeNull();
  });
});

describe('RecipeCards calories chip', () => {
  const withCalories: RecipeSummary[] = [
    { id: 'c1', title: 'Porridge', tags: ['breakfast'], calories: 350 },
    { id: 'c2', title: 'Toast', calories: 200 },
  ];

  it('shows calories as an information chip next to the tags, even without tags, that does not filter', () => {
    const onTagClick = vi.fn();
    const onOpen = vi.fn();
    renderWithProviders(
      <RecipeCards recipes={withCalories} onOpen={onOpen} renderActions={() => null} onTagClick={onTagClick} showCalories />
    );

    const chips = screen.getAllByTestId('recipe-calories-chip');
    expect(chips.map((chip) => chip.textContent)).toEqual([
      tr('calories.kcal', { count: 350 }),
      tr('calories.kcal', { count: 200 }),
    ]);
    expect(screen.queryByRole('button', { name: tr('calories.kcal', { count: 350 }) })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: tr('recipes.tagFilter.showAria', { tag: 'Breakfast' }) })).toBeInTheDocument();

    expect(chips[0]).toHaveStyle({ pointerEvents: 'none' });
  });

  it('hides the calories chip when calories are not shown or unknown', () => {
    const { unmount } = renderWithProviders(
      <RecipeCards recipes={withCalories} onOpen={vi.fn()} renderActions={() => null} />
    );
    expect(screen.queryByTestId('recipe-calories-chip')).not.toBeInTheDocument();
    unmount();

    renderWithProviders(
      <RecipeCards recipes={[{ id: 'x', title: 'Mystery' }]} onOpen={vi.fn()} renderActions={() => null} showCalories />
    );
    expect(screen.queryByTestId('recipe-calories-chip')).not.toBeInTheDocument();
  });
});