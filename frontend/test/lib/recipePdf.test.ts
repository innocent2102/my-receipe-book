// @vitest-environment node
import { readFileSync } from 'fs';
import { join } from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { jsPDF } from 'jspdf';
import { downloadRecipePdf, recipePdfContent, type RecipePdfSource } from '@/lib/recipePdf';
import type { TranslationKey } from '@/i18n/translations';
import { tr } from '../utils/render';

/** Real jsPDF documents whose text and save calls are recorded. */
const pdf = vi.hoisted(() => ({ docs: [] as jsPDF[], texts: [] as unknown[], saved: [] as string[] }));
vi.mock('jspdf', async (importOriginal) => {
  const real = await importOriginal<typeof import('jspdf')>();
  class RecordingPdf extends real.jsPDF {
    constructor(...args: ConstructorParameters<typeof real.jsPDF>) {
      super(...args);
      pdf.docs.push(this);
      const text = this.text.bind(this);
      this.text = ((value: string, ...rest: [number, number]) => {
        pdf.texts.push(value);
        return text(value, ...rest);
      }) as typeof this.text;
      this.save = ((filename: string) => {
        pdf.saved.push(filename);
        return this;
      }) as unknown as typeof this.save;
    }
  }
  return { ...real, jsPDF: RecordingPdf };
});

const t = (key: TranslationKey, values?: Record<string, string | number>) => tr(key, values, 'pl');

const recipe: RecipePdfSource = {
  title: '  Żurek z jajkiem ',
  prepTime: 15,
  cookTime: 30,
  servings: 4,
  ingredients: [
    { name: 'Zakwas', amount: 0.5, unit: 'l' },
    { name: '  ', amount: 1, unit: 'g' },
    { name: 'Sól', amount: 0, unit: '' },
  ],
  instructions: ['Zagotuj wodę.', '  ', 'Dodaj zakwas.'],
  sourceUrl: 'https://example.com/zurek',
};

describe('recipePdfContent', () => {
  it('keeps only the information needed to cook', () => {
    expect(recipePdfContent(recipe, t, 'pl')).toEqual({
      title: 'Żurek z jajkiem',
      headings: { ingredients: t('detail.ingredients'), instructions: t('detail.instructions') },
      facts: [
        `${t('detail.stat.prep')}: ${t('detail.minutes', { minutes: 15 })}`,
        `${t('detail.stat.cook')}: ${t('detail.minutes', { minutes: 30 })}`,
        `${t('detail.stat.total')}: ${t('detail.minutes', { minutes: 45 })}`,
        `${t('detail.stat.servings')}: 4`,
      ],
      ingredients: ['0,5 l Zakwas', 'Sól'],
      steps: ['Zagotuj wodę.', 'Dodaj zakwas.'],
      source: `${t('recipe.source')}: https://example.com/zurek`,
    });
  });

  it('leaves out what the recipe does not have', () => {
    const content = recipePdfContent({ title: 'Toast', cookTime: 5 }, t, 'en');
    expect(content.facts).toEqual([`${t('detail.stat.cook')}: ${t('detail.minutes', { minutes: 5 })}`]);
    expect(content).toMatchObject({ ingredients: [], steps: [], source: undefined });
  });

  it('shows amounts in the chosen measurement system', () => {
    expect(recipePdfContent(recipe, t, 'pl', 'us').ingredients).toEqual(['2 ⅛ kubka Zakwas', 'Sól']);
    expect(recipePdfContent(recipe, t, 'pl', 'metric').ingredients).toEqual(['0,5 l Zakwas', 'Sól']);
  });
});

describe('downloadRecipePdf', () => {
  const fontsDir = join(__dirname, '../../public/fonts');

  beforeEach(() => {
    pdf.docs.length = 0;
    pdf.texts.length = 0;
    pdf.saved.length = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => new Response(readFileSync(join(fontsDir, url.replace('/fonts/', '')))))
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('writes the recipe as text with the embedded font and saves it under the recipe name', async () => {
    await downloadRecipePdf(recipe, t, 'pl');

    expect(fetch).toHaveBeenCalledWith('/fonts/NotoSans-Regular.ttf');
    expect(fetch).toHaveBeenCalledWith('/fonts/NotoSans-Bold.ttf');
    expect(pdf.texts).toEqual(
      expect.arrayContaining(['Żurek z jajkiem', '•', '0,5 l Zakwas', '1.', 'Zagotuj wodę.', '2.', 'Dodaj zakwas.'])
    );
    expect(pdf.saved).toEqual(['zurek-z-jajkiem.pdf']);
    const [doc] = pdf.docs;
    expect(doc.getFontList()).toHaveProperty('NotoSans');
    expect(doc.getNumberOfPages()).toBe(1);
  });

  it('wraps long steps and continues on a new page', async () => {
    const long = 'Mieszaj powoli drewnianą łyżką, aż masa zgęstnieje. '.repeat(8);
    await downloadRecipePdf({ title: 'Long', instructions: Array(15).fill(long) }, t, 'pl');

    expect(pdf.docs[0].getNumberOfPages()).toBeGreaterThan(1);
    const stepLines = pdf.texts.filter(
      (line) => typeof line === 'string' && !/^\d+\.$/.test(line) && line !== 'Long' && line !== t('detail.instructions')
    );
    // Each long step is wrapped onto several lines.
    expect(stepLines.length).toBeGreaterThan(15 * 2);
  });

  it('fails without saving when the font cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 404 })));
    await expect(downloadRecipePdf(recipe, t, 'en')).rejects.toThrow('NotoSans-Regular.ttf');
    expect(pdf.saved).toEqual([]);
  });
});