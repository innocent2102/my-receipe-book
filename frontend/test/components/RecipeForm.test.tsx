import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RecipeForm, type RecipeFormValues } from '@/components/RecipeForm';
import { fetchCalls, jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
import { signedIn } from '../utils/nextMocks';

type FetchHandler = (url: string, init?: RequestInit) => Response | Promise<Response>;

let imageHandler: FetchHandler;
let fetchMock: ReturnType<typeof vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>>;

beforeEach(() => {
  imageHandler = () => jsonResponse({ success: true, data: { url: '/api/images/new' } });
  fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('/api/images')) return imageHandler(url, init);
    if (url.startsWith('/api/tags')) return jsonResponse({ success: true, data: ['dinner'] });
    if (url.startsWith('/api/units')) {
      return jsonResponse({ success: true, data: init?.method === 'DELETE' ? ['g'] : ['g', 'tbsp'] });
    }
    return jsonResponse({ success: true, data: ['flour'] });
  });
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function renderForm(initialValues?: RecipeFormValues, linkableRecipes?: { id: string; title: string }[]) {
  const onSubmit = vi.fn<(values: RecipeFormValues) => Promise<void>>().mockResolvedValue(undefined);
  const onCancel = vi.fn();
  const user = userEvent.setup();
  const view = renderWithProviders(
    <RecipeForm
      initialValues={initialValues}
      linkableRecipes={linkableRecipes}
      submitLabel="Save"
      submittingLabel="Saving"
      onSubmit={onSubmit}
      onCancel={onCancel}
    />
  );
  return { ...view, user, onSubmit, onCancel };
}

const titleInput = () => screen.getByRole('textbox', { name: /^Recipe Title/ });
const deleteButtons = () => screen.getAllByTestId('DeleteIcon').map((icon) => icon.closest('button')!);
const submittedValues = (onSubmit: ReturnType<typeof renderForm>['onSubmit']) => onSubmit.mock.calls[0][0];

describe('RecipeForm', () => {
  describe('serve with', () => {
    const recipes = [
      { id: 'r2', title: 'Fries' },
      { id: 'r3', title: 'Green salad' },
    ];

    it('links picked recipes and web links, and submits them in order', async () => {
      const { user, onSubmit } = renderForm({ title: 'Steak', ingredients: [], instructions: [] }, recipes);

      const picker = screen.getByRole('combobox', { name: tr('add.servedWithRecipe') });
      await user.type(picker, 'sal');
      await user.click(await screen.findByRole('option', { name: 'Green salad' }));
      expect(picker).toHaveValue('');

      await user.type(screen.getByRole('textbox', { name: tr('add.servedWithUrl') }), 'https://example.com/sauce');
      await user.type(screen.getByRole('textbox', { name: tr('add.servedWithUrlTitle') }), 'Pepper sauce');
      await user.click(screen.getByRole('button', { name: tr('add.servedWithAddLink') }));

      // Already linked recipes are not offered again.
      await user.click(picker);
      expect(screen.queryByRole('option', { name: 'Green salad' })).not.toBeInTheDocument();
      expect(screen.getByRole('option', { name: 'Fries' })).toBeInTheDocument();
      await user.keyboard('{Escape}');

      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(submittedValues(onSubmit).servedWith).toEqual([
        { recipeId: 'r3', title: 'Green salad' },
        { url: 'https://example.com/sauce', title: 'Pepper sauce' },
      ]);
    });

    it('rejects addresses that are not web links', async () => {
      const { user } = renderForm(undefined, recipes);
      const url = screen.getByRole('textbox', { name: tr('add.servedWithUrl') });

      await user.type(url, 'javascript:alert(1)');
      await user.click(screen.getByRole('button', { name: tr('add.servedWithAddLink') }));

      expect(screen.getByText(tr('add.servedWithUrlInvalid'))).toBeInTheDocument();
      expect(url).toHaveValue('javascript:alert(1)');
    });

    it('removes a link and submits none once all are gone', async () => {
      const { user, onSubmit } = renderForm(
        { title: 'Steak', ingredients: [], instructions: [], servedWith: [{ recipeId: 'r2', title: 'Fries' }] },
        recipes
      );

      const chip = screen.getByText('Fries').closest('.MuiChip-root') as HTMLElement;
      await user.click(within(chip).getByTestId('CancelIcon'));
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(submittedValues(onSubmit).servedWith).toBeUndefined();
    });
  });

  it('submits pre-filled values unchanged, without row ids', async () => {
    const initial: RecipeFormValues = {
      title: 'Pancakes',
      description: 'Fluffy',
      ingredients: [{ name: 'flour', amount: 200, unit: 'g' }],
      instructions: ['Mix', 'Fry'],
      prepTime: 5,
      cookTime: 10,
      servings: 2,
      tags: ['breakfast'],
      videoUrl: 'https://youtu.be/dQw4w9WgXcQ',
      imageUrl: 'https://example.com/p.jpg',
    };
    const { user, onSubmit } = renderForm(initial);

    expect(screen.getByTitle(tr('add.videoPreview'))).toHaveAttribute(
      'src',
      expect.stringContaining('dQw4w9WgXcQ')
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));

    // Steps without durations end up with an explicit, empty timer list.
    expect(onSubmit).toHaveBeenCalledWith({ ...initial, timers: [] });
  });

  it('builds the payload from typed values, trimming text and dropping empty optionals', async () => {
    const { user, onSubmit } = renderForm();

    await user.type(titleInput(), '  Soup  ');
    await user.type(screen.getByLabelText(tr('add.servings')), '4');

    await user.click(screen.getByRole('button', { name: tr('add.addIngredient') }));
    await user.type(screen.getByRole('combobox', { name: tr('add.ingredientName') }), 'carrot');
    await user.type(screen.getByLabelText(tr('add.amount')), '2');
    await user.type(screen.getByLabelText(tr('add.unit')), 'pcs');

    await user.click(screen.getByRole('button', { name: tr('add.addStep') }));
    await user.type(screen.getByPlaceholderText(tr('add.stepPlaceholder', { number: 1 })), ' Chop ');

    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(submittedValues(onSubmit)).toEqual({
      title: 'Soup',
      description: undefined,
      ingredients: [{ name: 'carrot', amount: 2, unit: 'pcs' }],
      instructions: ['Chop'],
      timers: [],
      prepTime: undefined,
      cookTime: undefined,
      servings: 4,
      tags: undefined,
      videoUrl: undefined,
      imageUrl: undefined,
    });
  });

  it('moves ingredient rows with their unsaved values and keeps keyboard focus', async () => {
    const { user, onSubmit } = renderForm({
      title: 'Soup',
      ingredients: [
        { name: 'Water', amount: 1, unit: 'l' },
        { name: 'Salt', amount: 1, unit: 'g' },
      ],
      instructions: [],
    });

    const up = (number: number) => screen.getByRole('button', {
      name: tr('add.moveIngredientUp', { number }),
    });
    const down = (number: number) => screen.getByRole('button', {
      name: tr('add.moveIngredientDown', { number }),
    });

    expect(up(1)).toBeDisabled();
    expect(down(2)).toBeDisabled();
    const saltAmount = screen.getAllByRole('spinbutton', { name: tr('add.amount') })[1];
    await user.clear(saltAmount);
    await user.type(saltAmount, '4');

    up(2).focus();
    await user.keyboard('{Enter}');
    expect(down(1)).toHaveFocus();
    expect(screen.getAllByRole('combobox', { name: tr('add.ingredientName') })[0]).toHaveValue('Salt');

    await user.click(down(1));
    expect(up(2)).toHaveFocus();
    await user.keyboard('{Enter}');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    expect(submittedValues(onSubmit).ingredients).toEqual([
      { name: 'Salt', amount: 4, unit: 'g' },
      { name: 'Water', amount: 1, unit: 'l' },
    ]);
  });

  it('focuses the name of a newly added ingredient so it can be typed straight away', async () => {
    const { user, onSubmit } = renderForm({
      title: 'T',
      ingredients: [{ name: 'salt', amount: 1, unit: 'g' }],
      instructions: [],
    });

    await user.click(screen.getByRole('button', { name: tr('add.addIngredient') }));
    expect(screen.getAllByRole('combobox', { name: tr('add.ingredientName') })[0]).toHaveFocus();
    await user.keyboard('pepper');
    await user.click(screen.getByRole('button', { name: tr('add.addIngredient') }));
    expect(screen.getAllByRole('combobox', { name: tr('add.ingredientName') })[0]).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(submittedValues(onSubmit).ingredients.map((ingredient) => ingredient.name)).toEqual([
      '',
      'pepper',
      'salt',
    ]);
  });

  it('focuses a newly added step so it can be typed straight away', async () => {
    const { user, onSubmit } = renderForm({ title: 'T', ingredients: [], instructions: ['Boil'] });

    await user.click(screen.getByRole('button', { name: tr('add.addStep') }));
    expect(screen.getByPlaceholderText(tr('add.stepPlaceholder', { number: 2 }))).toHaveFocus();
    await user.keyboard('Serve');

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(submittedValues(onSubmit).instructions).toEqual(['Boil', 'Serve']);
  });

  it('prepends new ingredient rows, appends steps and removes rows', async () => {
    const { user, onSubmit } = renderForm({
      title: 'T',
      ingredients: [{ name: 'salt', amount: 1, unit: 'g' }],
      instructions: ['first'],
    });

    await user.click(screen.getByRole('button', { name: tr('add.addIngredient') }));
    const names = screen.getAllByRole('combobox', { name: tr('add.ingredientName') });
    expect(names.map((input) => (input as HTMLInputElement).value)).toEqual(['', 'salt']);

    await user.click(screen.getByRole('button', { name: tr('add.addStep') }));
    expect(screen.getByPlaceholderText(tr('add.stepPlaceholder', { number: 2 }))).toHaveValue('');

    // Delete buttons: [new ingredient, salt, step 1, step 2]
    await user.click(deleteButtons()[1]);
    await user.click(deleteButtons()[1]);
    expect(screen.queryByPlaceholderText(tr('add.stepPlaceholder', { number: 2 }))).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(submittedValues(onSubmit)).toMatchObject({
      ingredients: [{ name: '', amount: 0, unit: '' }],
      instructions: [''],
    });
  });

  it('remembers a typed ingredient name in the catalog on blur', async () => {
    const { user } = renderForm();
    await user.click(screen.getByRole('button', { name: tr('add.addIngredient') }));
    await user.type(screen.getByRole('combobox', { name: tr('add.ingredientName') }), 'Leek');
    await user.tab();

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/ingredients?locale=en',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ name: 'Leek' }) })
      )
    );
  });

  it('suggests known units, remembers a typed one on blur and can forget one', async () => {
    const { user, onSubmit } = renderForm({ title: 'T', ingredients: [], instructions: [] });
    await user.click(screen.getByRole('button', { name: tr('add.addIngredient') }));
    const unit = screen.getByRole('combobox', { name: tr('add.unit') });

    await user.click(unit);
    expect(await screen.findByRole('option', { name: /^tbsp/ })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: tr('add.forgetUnitAria', { name: 'tbsp' }) }));
    expect(fetchMock).toHaveBeenCalledWith('/api/units?locale=en&name=tbsp', { method: 'DELETE' });
    expect(screen.queryByRole('option', { name: /^tbsp/ })).not.toBeInTheDocument();

    await user.type(unit, 'g');
    await user.click(screen.getByRole('option', { name: /^g/ }));
    expect(unit).toHaveValue('g');

    await user.clear(unit);
    await user.type(unit, 'pinch');
    await user.tab();
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/units?locale=en',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ name: 'pinch' }) })
      )
    );

    await user.type(screen.getByRole('combobox', { name: tr('add.ingredientName') }), 'Salt');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(submittedValues(onSubmit).ingredients).toEqual([
      expect.objectContaining({ name: 'Salt', unit: 'pinch' }),
    ]);
  });

  describe('validation', () => {
    it('requires a non-blank title', async () => {
      const { user, onSubmit } = renderForm();
      await user.type(titleInput(), '   ');
      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(screen.getByRole('alert')).toHaveTextContent(tr('add.titleRequired'));
      expect(onSubmit).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Close' }));
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });

    it('rejects links that are not YouTube videos', async () => {
      const { user, onSubmit } = renderForm({ title: 'T', ingredients: [], instructions: [] });
      await user.type(screen.getByLabelText(tr('add.videoUrl')), 'https://vimeo.com/1');

      expect(screen.getByText(tr('add.videoUrlInvalid'))).toBeInTheDocument();
      expect(screen.queryByTitle(tr('add.videoPreview'))).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(screen.getByRole('alert')).toHaveTextContent(tr('add.videoUrlInvalid'));
      expect(onSubmit).not.toHaveBeenCalled();
    });

    it('flags image links that cannot be displayed', async () => {
      const { user } = renderForm();
      await user.type(screen.getByLabelText(tr('add.imageUrl')), 'not a url');
      expect(screen.getByText(tr('add.imageUrlInvalid'))).toBeInTheDocument();
    });
  });

  describe('submitting', () => {
    const minimal: RecipeFormValues = { title: 'T', ingredients: [], instructions: [] };

    it('shows the submitting label while saving', async () => {
      const { user, onSubmit } = renderForm(minimal);
      let resolve!: () => void;
      onSubmit.mockReturnValue(new Promise<void>((r) => (resolve = r)));

      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(screen.getByRole('button', { name: 'Saving' })).toBeDisabled();
      expect(screen.getByRole('button', { name: tr('common.cancel') })).toBeDisabled();

      resolve();
      expect(await screen.findByRole('button', { name: 'Save' })).toBeEnabled();
    });

    it.each([
      ['an Error message', new Error('Server said no'), 'Server said no'],
      ['a generic message for other values', 'oops', tr('add.saveFailedGeneric')],
    ])('surfaces %s when saving fails', async (_label, failure, message) => {
      vi.spyOn(console, 'error').mockImplementation(() => undefined);
      const { user, onSubmit } = renderForm(minimal);
      onSubmit.mockRejectedValue(failure);

      await user.click(screen.getByRole('button', { name: 'Save' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(message);
      expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    });

    it('calls onCancel', async () => {
      const { user, onCancel } = renderForm();
      await user.click(screen.getByRole('button', { name: tr('common.cancel') }));
      expect(onCancel).toHaveBeenCalledTimes(1);
    });
  });

  describe('tags', () => {
    it('adds trimmed tags once (case-insensitively) and removes them', async () => {
      const { user, onSubmit } = renderForm({ title: 'T', ingredients: [], instructions: [] });
      const input = screen.getByRole('combobox', { name: tr('add.addTagLabel') });
      const addButton = screen.getByRole('button', { name: tr('common.add') });
      expect(addButton).toBeDisabled();

      await user.type(input, '  Quick   meal ');
      await user.click(addButton);
      expect(screen.getByRole('button', { name: 'Quick meal' })).toBeInTheDocument();
      expect(input).toHaveValue('');
      await waitFor(() =>
        expect(fetchMock).toHaveBeenCalledWith(
          '/api/tags?locale=en',
          expect.objectContaining({ method: 'POST', body: JSON.stringify({ name: 'Quick meal' }) })
        )
      );

      await user.type(input, 'quick MEAL');
      await user.click(addButton);
      expect(screen.getAllByRole('button', { name: /quick meal/i })).toHaveLength(1);

      await user.clear(input);
      await user.type(input, 'Vegan');
      fireEvent.keyDown(input, { key: 'Enter' });
      expect(await screen.findByRole('button', { name: 'Vegan' })).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Quick meal' }).querySelector('svg')!);
      expect(screen.queryByRole('button', { name: 'Quick meal' })).not.toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Save' }));
      expect(submittedValues(onSubmit).tags).toEqual(['Vegan']);
    });
  });

  describe('photo', () => {
    function fileInput(container: HTMLElement) {
      return container.querySelector('input[type="file"]') as HTMLInputElement;
    }

    it('uploads a picked file and uses the returned address', async () => {
      const { container, user } = renderForm();
      const file = new File(['img'], 'photo.png', { type: 'image/png' });
      fireEvent.change(fileInput(container), { target: { files: [file] } });

      await waitFor(() => expect(screen.getByLabelText(tr('add.imageUrl'))).toHaveValue('/api/images/new'));
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/images',
        expect.objectContaining({ method: 'POST', body: file, headers: { 'Content-Type': 'image/png' } })
      );

      await user.click(screen.getByRole('button', { name: tr('add.imageRemove') }));
      expect(screen.getByLabelText(tr('add.imageUrl'))).toHaveValue('');
    });

    it('rejects unsupported files without uploading', async () => {
      const { container } = renderForm();
      const file = new File(['text'], 'notes.txt', { type: 'text/plain' });
      fireEvent.change(fileInput(container), { target: { files: [file] } });

      expect(await screen.findByRole('alert')).toHaveTextContent(tr('add.imageError.unsupported_type'));
      expect(fetchMock).not.toHaveBeenCalledWith('/api/images', expect.anything());
    });

    it.each([
      ['too_large', tr('add.imageError.too_large')],
      ['something_else', tr('add.imageError.generic')],
    ])('maps the server error code %s to a message', async (code, message) => {
      imageHandler = () => jsonResponse({ success: false, code }, 400);
      const { container } = renderForm();
      fireEvent.change(fileInput(container), {
        target: { files: [new File(['img'], 'p.jpg', { type: 'image/jpeg' })] },
      });
      expect(await screen.findByRole('alert')).toHaveTextContent(message);
    });

    it('uploads a picture pasted into the photo area', async () => {
      renderForm();
      const file = new File(['img'], 'p.webp', { type: 'image/webp' });
      fireEvent.paste(screen.getByLabelText(tr('add.imageUrl')), {
        clipboardData: { items: [{ kind: 'file', type: 'image/webp', getAsFile: () => file }], files: [file] },
      });
      await waitFor(() => expect(screen.getByLabelText(tr('add.imageUrl'))).toHaveValue('/api/images/new'));
    });

    it('explains when the clipboard holds no picture', async () => {
      const { user } = renderForm();
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      await user.click(screen.getByRole('button', { name: tr('add.imagePaste') }));
      expect(await screen.findByRole('alert')).toHaveTextContent(tr('add.imageError.clipboard_empty'));
    });
  });
});

describe('RecipeForm calories', () => {
  function stubCalories(tracking: boolean, estimate: () => Response = () => jsonResponse({ success: false }, 500)) {
    signedIn();
    const mock = stubFetch((url) => {
      if (url === '/api/user-settings') {
        return jsonResponse({ success: true, data: { calorieTracking: tracking, dailyCalorieLimit: 2000 } });
      }
      if (url === '/api/ai-features') return jsonResponse({ success: true, data: { calorie_estimate: true } });
      if (url === '/api/recipes/calorie-estimate') return estimate();
      return jsonResponse({ success: true, data: [] });
    });
    return mock;
  }

  const soup: RecipeFormValues = {
    title: 'Soup',
    servings: 2,
    ingredients: [{ name: 'Lentils', amount: 200, unit: 'g' }],
    instructions: [],
    calories: 350,
  };

  it('hides calories for users who do not track them but keeps the saved value', async () => {
    const mock = stubCalories(false);
    const { user, onSubmit } = renderForm(soup);
    await waitFor(() => expect(fetchCalls(mock, 'GET', '/api/user-settings')).toHaveLength(1));
    expect(screen.queryByLabelText(tr('calories.label'))).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(submittedValues(onSubmit).calories).toBe(350);
  });

  it('counts the calories with AI and submits them', async () => {
    const mock = stubCalories(true, () =>
      jsonResponse({ success: true, data: { caloriesPerServing: 410, totalCalories: 820, servings: 2 } })
    );
    const { user, onSubmit } = renderForm({ ...soup, calories: undefined });
    const field = await screen.findByLabelText(tr('calories.label'));
    expect(field).toHaveValue('');

    await user.click(await screen.findByRole('button', { name: new RegExp(tr('calories.count')) }));

    await waitFor(() => expect(field).toHaveValue('410'));
    expect(screen.getByText(tr('calories.estimated', { count: 410, total: 820, servings: 2 }))).toBeInTheDocument();
    expect(fetchCalls(mock, 'POST', '/api/recipes/calorie-estimate')[0].body).toEqual({
      title: 'Soup',
      servings: 2,
      ingredients: [{ name: 'Lentils', amount: 200, unit: 'g' }],
    });

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(submittedValues(onSubmit).calories).toBe(410);
  });

  it('asks for ingredients before counting and explains AI errors', async () => {
    stubCalories(true, () => jsonResponse({ success: false, code: 'ai_unavailable' }, 503));
    const { user } = renderForm({ title: 'Soup', ingredients: [], instructions: [] });
    const count = await screen.findByRole('button', { name: new RegExp(tr('calories.count')) });

    await user.click(count);
    expect(screen.getByText(tr('calories.error.missing_ingredients'))).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: tr('add.addIngredient') }));
    await user.type(screen.getAllByRole('combobox', { name: tr('add.ingredientName') })[0], 'Rice');
    await user.click(count);
    expect(await screen.findByText(tr('calories.error.ai_unavailable'))).toBeInTheDocument();
  });

  it('rejects calories that are not a plausible whole number', async () => {
    stubCalories(true);
    const { user, onSubmit } = renderForm({ ...soup, calories: undefined });
    await user.type(await screen.findByLabelText(tr('calories.label')), '12.5');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(screen.getAllByText(tr('calories.invalid')).length).toBeGreaterThan(0);
    expect(onSubmit).not.toHaveBeenCalled();
  });
});
describe('RecipeForm step timers', () => {
  const step = (number: number) => screen.getByPlaceholderText(tr('add.stepPlaceholder', { number }));
  const stepTimers = (number: number) => screen.getByRole('group', { name: tr('timer.stepTimersAria', { number }) });
  const minutesField = (dialog: HTMLElement) =>
    within(dialog).getByRole('spinbutton', { name: `${tr('timer.duration')}: ${tr('timer.minutes')}` });

  it('detects durations while typing a step and submits them with the step index', async () => {
    const { user, onSubmit } = renderForm({ title: 'Cake', ingredients: [], instructions: ['Mix.'] });
    await user.click(screen.getByRole('button', { name: tr('add.addStep') }));
    await user.type(step(2), 'Bake for 20–25 minutes, then cool for 1 hour.');

    expect(within(stepTimers(2)).getByRole('button', { name: tr('timer.editAria', { duration: '20 min – 25 min' }) })).toBeInTheDocument();
    expect(within(stepTimers(2)).getByRole('button', { name: tr('timer.editAria', { duration: '1 h' }) })).toBeInTheDocument();
    expect(within(stepTimers(1)).queryAllByRole('button', { name: /^Edit timer/ })).toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(submittedValues(onSubmit).timers).toEqual([
      { step: 1, seconds: 1200, maxSeconds: 1500, text: '20–25 minutes' },
      { step: 1, seconds: 3600, text: '1 hour' },
    ]);
  });

  it('lets the user correct, remove and add timers by hand', async () => {
    const { user, onSubmit } = renderForm({ title: 'Stew', ingredients: [], instructions: ['Simmer for 2 hours, then rest 10 minutes.', 'Serve.'] });

    // Correct the detected duration and name it.
    await user.click(within(stepTimers(1)).getByRole('button', { name: tr('timer.editAria', { duration: '2 h' }) }));
    let dialog = screen.getByRole('dialog', { name: tr('timer.editTitle') });
    await user.clear(within(dialog).getByRole('spinbutton', { name: `${tr('timer.duration')}: ${tr('timer.hours')}` }));
    await user.type(minutesField(dialog), '90');
    await user.type(within(dialog).getByRole('textbox', { name: tr('timer.label') }), 'Stew');
    await user.click(within(dialog).getByRole('button', { name: tr('timer.save') }));

    // Remove a detected one.
    const rest = within(await screen.findByRole('group', { name: tr('timer.stepTimersAria', { number: 1 }) })).getByRole('button', { name: tr('timer.editAria', { duration: '10 min' }) });
    await user.click(within(rest).getByTestId('CancelIcon'));

    // Add one to a step without a duration in its text.
    await user.click(await screen.findByRole('button', { name: tr('timer.addToStepAria', { number: 2 }) }));
    dialog = screen.getByRole('dialog', { name: tr('timer.addTitle') });
    await user.type(minutesField(dialog), '5');
    await user.click(within(dialog).getByRole('button', { name: tr('timer.save') }));

    // Saving a timer must not submit the recipe form around it.
    expect(onSubmit).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(submittedValues(onSubmit).timers).toEqual([
      { step: 0, seconds: 5400, label: 'Stew', text: '2 hours' },
      { step: 1, seconds: 300 },
    ]);

  });

  it('keeps saved timers instead of detecting them again', async () => {
    const { user, onSubmit } = renderForm({
      title: 'Bread',
      ingredients: [],
      instructions: ['Bake for 40 minutes.'],
      timers: [],
    });
    expect(within(stepTimers(1)).queryAllByRole('button', { name: /^Edit timer/ })).toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(submittedValues(onSubmit).timers).toEqual([]);
  });

  it('submits the rating and personal notes', async () => {
    const { user, onSubmit } = renderForm({ title: 'Bread', ingredients: [], instructions: [], rating: 2, notes: 'Old note' });
    fireEvent.click(screen.getByRole('radio', { name: '5 Stars' }));
    const notes = screen.getByRole('textbox', { name: tr('add.notes') });
    await user.clear(notes);
    await user.type(notes, '  Use less salt  ');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(submittedValues(onSubmit)).toMatchObject({ rating: 5, notes: 'Use less salt' });
  });
});