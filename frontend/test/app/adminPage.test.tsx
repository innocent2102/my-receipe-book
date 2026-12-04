import { afterEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import AdminPage from '@/app/admin/page';
import type { AdminFeedback, AdminImportReports } from '@/lib/admin';
import { jsonResponse, renderWithProviders, stubFetch, tr } from '../utils/render';
import { signedIn } from '../utils/nextMocks';

afterEach(() => {
  vi.unstubAllGlobals();
});

const feedback: AdminFeedback = {
  items: [
    {
      id: 'f2',
      userId: 'u2',
      userEmail: 'bob@example.com',
      rating: 5,
      comment: 'Love it',
      page: '/recipes',
      userAgent: 'Firefox',
      createdAt: '2026-01-02T10:00:00.000Z',
    },
    {
      id: 'f1',
      userId: 'u1',
      userEmail: null,
      rating: 2,
      comment: null,
      page: null,
      userAgent: null,
      createdAt: '2026-01-01T10:00:00.000Z',
    },
  ],
  summary: { count: 2, averageRating: 3.5, ratingCounts: { 1: 0, 2: 1, 3: 0, 4: 0, 5: 1 } },
};

const importReports: AdminImportReports = {
  items: [
    {
      id: 'r2',
      userId: 'u2',
      userEmail: 'bob@example.com',
      method: 'url',
      sourceUrl: 'https://example.com/soup',
      aiUsed: true,
      errorCode: null,
      comment: 'Steps are missing',
      draft: {
        title: 'Soup',
        ingredients: [{ name: 'Water', amount: 1, unit: 'l' }],
        instructions: ['Boil'],
        sourceUrl: 'https://example.com/soup',
      },
      createdAt: '2026-01-02T10:00:00.000Z',
    },
    {
      id: 'r1',
      userId: 'u1',
      userEmail: null,
      method: 'photo',
      sourceUrl: null,
      aiUsed: true,
      errorCode: 'no_recipe_found',
      comment: null,
      draft: null,
      createdAt: '2026-01-01T10:00:00.000Z',
    },
  ],
  count: 2,
};

describe('AdminPage', () => {
  it('shows the feedback summary and every entry', async () => {
    signedIn();
    stubFetch(() => jsonResponse({ success: true, data: feedback }));
    renderWithProviders(<AdminPage />);

    expect(await screen.findByText('Love it')).toBeInTheDocument();
    expect(screen.getByText('3.5')).toBeInTheDocument();
    expect(screen.getByText(tr('admin.feedback.count.other', { count: 2 }))).toBeInTheDocument();
    expect(screen.getByText('bob@example.com')).toBeInTheDocument();
    expect(screen.getByText('/recipes')).toBeInTheDocument();
    expect(screen.getByText(tr('admin.feedback.unknownUser'))).toBeInTheDocument();
    expect(screen.getByText(tr('admin.feedback.noComment'))).toBeInTheDocument();
  });

  it('filters the entries by rating', async () => {
    signedIn();
    stubFetch(() => jsonResponse({ success: true, data: feedback }));
    const user = userEvent.setup();
    renderWithProviders(<AdminPage />);
    await screen.findByText('Love it');

    const filter = within(screen.getByRole('group', { name: tr('admin.feedback.filterAria') }));
    await user.click(filter.getByRole('button', { name: '2★' }));
    expect(screen.queryByText('Love it')).not.toBeInTheDocument();
    expect(screen.getByText(tr('admin.feedback.noComment'))).toBeInTheDocument();

    await user.click(filter.getByRole('button', { name: '3★' }));
    expect(screen.getByText(tr('admin.feedback.empty'))).toBeInTheDocument();
  });

  it('tells users who are not admins that they have no access', async () => {
    signedIn();
    stubFetch(() => jsonResponse({ success: false, error: 'Forbidden' }, 403));
    renderWithProviders(<AdminPage />);

    expect(await screen.findByText(tr('admin.forbidden'))).toBeInTheDocument();
  });

  it('offers a retry when loading fails', async () => {
    signedIn();
    let fail = true;
    const fetchMock = stubFetch(() =>
      fail ? jsonResponse({ success: false }, 500) : jsonResponse({ success: true, data: feedback })
    );
    const user = userEvent.setup();
    renderWithProviders(<AdminPage />);

    expect(await screen.findByText(tr('admin.feedback.loadError'))).toBeInTheDocument();
    fail = false;
    await user.click(screen.getByRole('button', { name: tr('admin.retry') }));

    expect(await screen.findByText('Love it')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('shows the reported imports with the imported recipe in the second tab', async () => {
    signedIn();
    const fetchMock = stubFetch((url) =>
      url === '/api/admin/import-reports'
        ? jsonResponse({ success: true, data: importReports })
        : jsonResponse({ success: true, data: feedback })
    );
    const user = userEvent.setup();
    renderWithProviders(<AdminPage />);
    await screen.findByText('Love it');

    await user.click(screen.getByRole('tab', { name: tr('admin.tabs.importReports') }));

    expect(await screen.findByText('Steps are missing')).toBeInTheDocument();
    expect(screen.getByText(tr('admin.importReports.count.other', { count: 2 }))).toBeInTheDocument();
    expect(screen.getByText(tr('admin.importReports.errorCode', { code: 'no_recipe_found' }))).toBeInTheDocument();
    expect(screen.getByText(tr('admin.importReports.noDraft'))).toBeInTheDocument();
    expect(screen.getByText(tr('admin.importReports.method.photo'))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'https://example.com/soup' })).toHaveAttribute(
      'rel',
      'noopener noreferrer'
    );

    await user.click(screen.getByRole('button', { name: tr('admin.importReports.recipeDetails', { title: 'Soup' }) }));
    expect(screen.getByText('1 l Water')).toBeInTheDocument();
    expect(screen.getByText('Boil')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: tr('admin.importReports.showJson') }));
    expect(screen.getByText(/"sourceUrl": "https:\/\/example.com\/soup"/)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/admin/import-reports', { cache: 'no-store' });
  });

  it('says so when no imports were reported', async () => {
    signedIn();
    stubFetch((url) =>
      url === '/api/admin/import-reports'
        ? jsonResponse({ success: true, data: { items: [], count: 0 } })
        : jsonResponse({ success: true, data: feedback })
    );
    const user = userEvent.setup();
    renderWithProviders(<AdminPage />);
    await screen.findByText('Love it');

    await user.click(screen.getByRole('tab', { name: tr('admin.tabs.importReports') }));
    expect(await screen.findByText(tr('admin.importReports.empty'))).toBeInTheDocument();
  });
});
