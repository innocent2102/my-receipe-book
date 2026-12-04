import { cleanup, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImportFromPhotoDialog } from '@/components/ImportFromPhotoDialog';
import { takeImport } from '@/lib/importDraft';
import { jsonResponse, renderWithProviders, tr } from '../utils/render';
import { router } from '../utils/nextMocks';

const draft = {
  title: 'Naleśniki',
  ingredients: [{ name: 'Mąka', amount: 200, unit: 'g' }, { name: 'Mleko', amount: 500, unit: 'ml' }],
  instructions: ['Wymieszaj', 'Smaż'],
};

const originalUrl = { createObjectURL: URL.createObjectURL, revokeObjectURL: URL.revokeObjectURL };

beforeEach(() => {
  vi.stubGlobal('createImageBitmap', undefined);
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:preview'), revokeObjectURL: vi.fn() });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  Object.assign(URL, originalUrl);
});

function setup(fetchMock: ReturnType<typeof vi.fn>) {
  vi.stubGlobal('fetch', fetchMock);
  const onClose = vi.fn();
  renderWithProviders(<ImportFromPhotoDialog open onClose={onClose} />);
  return { onClose, user: userEvent.setup() };
}

const readButton = () => screen.getByRole('button', { name: tr('photoImport.read') });
const file = (type = 'image/jpeg') => new File([new Uint8Array([1, 2, 3])], 'page.jpg', { type });

describe('ImportFromPhotoDialog', () => {
  it('reads a recipe from the chosen photo and continues to the add page', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: true, data: draft }));
    const { onClose, user } = setup(fetchMock);
    expect(readButton()).toBeDisabled();

    const photo = file();
    await user.upload(screen.getByTestId('photo-import-input'), photo);
    expect(await screen.findByAltText(tr('photoImport.previewAlt'))).toHaveAttribute('src', 'blob:preview');
    expect(screen.getByRole('button', { name: tr('photoImport.chooseAnother') })).toBeInTheDocument();

    await user.click(readButton());
    expect(await screen.findByText('Naleśniki')).toBeInTheDocument();
    expect(screen.getByText(tr('urlImport.summary', { ingredients: 2, steps: 2 }))).toBeInTheDocument();
    expect(screen.getByText(tr('photoImport.aiNotice'))).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/recipes/from-photo', {
      method: 'POST',
      headers: { 'Content-Type': 'image/jpeg' },
      body: photo,
    });

    await user.click(screen.getByRole('button', { name: tr('urlImport.continue') }));
    expect(onClose).toHaveBeenCalled();
    expect(router.push).toHaveBeenCalledWith('/recipes/add');
    expect(takeImport()).toEqual({ draft, info: { method: 'photo', aiUsed: true } });
  });

  it('shows the message for the error code the backend returns', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(jsonResponse({ success: false, code: 'no_recipe_found' }, 422));
    const { user } = setup(fetchMock);
    await user.upload(screen.getByTestId('photo-import-input'), file());
    await user.click(readButton());
    expect(await screen.findByText(tr('photoImport.error.no_recipe_found'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: tr('urlImport.continue') })).toBeNull();
  });

  it('falls back to a generic message for unknown codes', async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ success: false, code: 'weird' }, 500));
    const { user } = setup(fetchMock);
    await user.upload(screen.getByTestId('photo-import-input'), file());
    await user.click(readButton());
    expect(await screen.findByText(tr('photoImport.error.generic'))).toBeInTheDocument();
  });

  it('rejects an unsupported file without sending it', async () => {
    const fetchMock = vi.fn();
    const { user } = setup(fetchMock);
    await user.upload(screen.getByTestId('photo-import-input'), file('image/heic'));
    await user.click(readButton());
    expect(await screen.findByText(tr('photoImport.error.unsupported_type'))).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
