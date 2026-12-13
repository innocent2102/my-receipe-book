import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { RecipeForm, type RecipeFormValues } from '@/components/RecipeForm';
import { jsonResponse, renderWithProviders, tr } from '../utils/render';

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

    expect(onSubmit).toHaveBeenCalledWith(initial);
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
