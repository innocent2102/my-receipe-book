import { describe, expect, it } from 'vitest';
import { featureSections } from '@/app/features/content';

describe('features page content', () => {
  const { en, pl } = featureSections;

  it('has the same sections in the same order in both locales', () => {
    expect(en.length).toBeGreaterThan(0);
    expect(pl.map((section) => section.id)).toEqual(en.map((section) => section.id));
  });

  it('has unique section ids', () => {
    const ids = en.map((section) => section.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('has the same number of items per section in both locales', () => {
    en.forEach((section, index) => {
      expect(pl[index].items.length, section.id).toBe(section.items.length);
    });
  });

  it('has no empty texts', () => {
    for (const section of [...en, ...pl]) {
      expect(section.title.trim(), section.id).not.toBe('');
      expect(section.summary.trim(), section.id).not.toBe('');
      expect(section.items.length, section.id).toBeGreaterThan(0);
      section.items.forEach((item) => expect(item.trim(), section.id).not.toBe(''));
    }
  });
});
