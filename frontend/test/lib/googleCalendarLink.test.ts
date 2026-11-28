import { describe, expect, it } from 'vitest';
import { googleCalendarEventUrl } from '@/lib/googleCalendarLink';

function params(url: string) {
  const parsed = new URL(url);
  expect(parsed.origin + parsed.pathname).toBe('https://calendar.google.com/calendar/render');
  return parsed.searchParams;
}

describe('googleCalendarEventUrl', () => {
  it('builds a one-hour event at the given local time', () => {
    const search = params(
      googleCalendarEventUrl({ title: 'Pierogi', date: '2024-05-10', time: '12:30' })
    );
    expect(search.get('action')).toBe('TEMPLATE');
    expect(search.get('text')).toBe('Pierogi');
    expect(search.get('dates')).toBe('20240510T123000/20240510T133000');
    expect(search.get('ctz')).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(search.has('details')).toBe(false);
  });

  it('defaults to 19:00 and includes details when given', () => {
    const search = params(
      googleCalendarEventUrl({ title: 'Soup', date: '2024-05-10', details: 'Notes & more' })
    );
    expect(search.get('dates')).toBe('20240510T190000/20240510T200000');
    expect(search.get('details')).toBe('Notes & more');
  });

  it('rolls the end over to the next day', () => {
    const search = params(googleCalendarEventUrl({ title: 'Late', date: '2024-12-31', time: '23:30' }));
    expect(search.get('dates')).toBe('20241231T233000/20250101T003000');
  });
});
