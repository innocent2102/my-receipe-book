import { cleanup, fireEvent, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AddRecipeImageDialog } from '@/components/AddRecipeImageDialog';
import { jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';

const recipe = { title: 'Tomato soup', ingredients: [{ name: 'Tomatoes' }], sourceUrl: 'https://cook.example/soup' };
const fromSource = {
  imageUrl: 'https://cook.example/soup.jpg',
  pageUrl: 'https://cook.example/soup',
  origin: 'source',
};
const fromWeb = {
  imageUrl: 'https://img.other.example/soup.jpg',
  pageUrl: 'https://www.other.example/tomato-soup',
  pageTitle: 'Tomato soup - Other',
  origin: 'web',
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function setup(props: Partial<Parameters<typeof AddRecipeImageDialog>[0]> = {}) {
  const onClose = vi.fn();
  const onSave = vi.fn().mockResolvedValue(undefined);
  renderWithProviders(
    <AddRecipeImageDialog open recipe={recipe} aiAvailable onClose={onClose} onSave={onSave} {...props} />
  );
  return { onClose, onSave, user: userEvent.setup() };
}

const saveButton = () => screen.getByRole('button', { name: tr('imageSearch.save') });

describe('AddRecipeImageDialog', () => {
  it('finds existing photos and saves the picked one as a link', async () => {
    const fetchMock = stubFetch(() =>
      jsonResponse({ success: true, data: { candidates: [fromSource, fromWeb] }, meta: { aiUsed: true } })
    );
    const { onClose, onSave, user } = setup();
    expect(saveButton()).toBeDisabled();

    await user.click(screen.getByRole('button', { name: new RegExp(tr('imageSearch.search')) }));

    expect(await screen.findByRole('option', { name: 'Tomato soup - Other' })).toBeInTheDocument();
    expect(screen.getByText(tr('imageSearch.fromSource'))).toBeInTheDocument();
    expect(screen.getByText('other.example')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/recipes/image-suggestions', expect.objectContaining({ method: 'POST' }));

    await user.click(screen.getByRole('option', { name: 'Tomato soup - Other' }));
    expect(screen.getByRole('option', { name: 'Tomato soup - Other' })).toHaveAttribute('aria-selected', 'true');
    await user.click(saveButton());

    expect(onSave).toHaveBeenCalledWith(fromWeb.imageUrl);
    expect(onClose).toHaveBeenCalled();
  });

  it('drops suggestions whose picture fails to load', async () => {
    stubFetch(() => jsonResponse({ success: true, data: { candidates: [fromSource, fromWeb] }, meta: { aiUsed: true } }));
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: new RegExp(tr('imageSearch.search')) }));
    const option = await screen.findByRole('option', { name: 'Tomato soup - Other' });

    fireEvent.error(option.querySelector('img') as HTMLImageElement);

    expect(screen.queryByRole('option', { name: 'Tomato soup - Other' })).toBeNull();
    expect(screen.getAllByRole('option')).toHaveLength(1);
  });

  it('saves a pasted image link and rejects one that is not http(s)', async () => {
    const { onSave, user } = setup();
    const input = screen.getByLabelText(tr('imageSearch.linkLabel'));

    await user.type(input, 'javascript:alert(1)');
    expect(screen.getByText(tr('imageSearch.linkInvalid'))).toBeInTheDocument();
    expect(saveButton()).toBeDisabled();

    await user.clear(input);
    await user.type(input, 'https://img.example/dish.jpg');
    expect(screen.getByAltText(tr('imageSearch.previewAlt'))).toHaveAttribute('src', 'https://img.example/dish.jpg');
    await user.click(saveButton());

    expect(onSave).toHaveBeenCalledWith('https://img.example/dish.jpg');
  });

  it('uploads a photo from the device and saves it right away', async () => {
    const fetchMock = stubFetch(() => jsonResponse({ success: true, data: { url: '/api/images/7' } }));
    const { onSave, user } = setup();

    await user.upload(
      screen.getByTestId('add-image-upload-input'),
      new File([new Uint8Array([1])], 'dish.png', { type: 'image/png' })
    );

    expect(fetchMock).toHaveBeenCalledWith('/api/images', expect.objectContaining({ method: 'POST' }));
    expect(onSave).toHaveBeenCalledWith('/api/images/7');
  });

  it('shows the message for the search error code', async () => {
    stubFetch(() => jsonResponse({ success: false, code: 'no_image_found' }, 422));
    const { user } = setup();
    await user.click(screen.getByRole('button', { name: new RegExp(tr('imageSearch.search')) }));
    expect(await screen.findByText(tr('imageSearch.error.no_image_found'))).toBeInTheDocument();
  });

  it('keeps the dialog open with an error when saving fails', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('boom'));
    const { onClose, user } = setup({ onSave });
    await user.type(screen.getByLabelText(tr('imageSearch.linkLabel')), 'https://img.example/dish.jpg');
    await user.click(saveButton());

    expect(await screen.findByText(tr('imageSearch.error.save'))).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('hides the search when there is neither AI nor a source page to look at', () => {
    setup({ aiAvailable: false, recipe: { title: 'Family soup' } });
    expect(screen.queryByRole('button', { name: new RegExp(tr('imageSearch.search')) })).toBeNull();
    expect(screen.getByLabelText(tr('imageSearch.linkLabel'))).toBeInTheDocument();
  });

  it('disables search and upload while offline, but a link can still be saved', async () => {
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
    const { onSave, user } = setup();

    expect(screen.queryByRole('button', { name: new RegExp(tr('imageSearch.search')) })).toBeNull();
    expect(screen.getByRole('button', { name: tr('add.imageUpload') })).toBeDisabled();

    await user.type(screen.getByLabelText(tr('imageSearch.linkLabel')), 'https://img.example/dish.jpg');
    await user.click(saveButton());
    expect(onSave).toHaveBeenCalledWith('https://img.example/dish.jpg');
  });
});
