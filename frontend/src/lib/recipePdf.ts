import type { jsPDF } from 'jspdf';
import type { TranslationKey } from '../i18n/translations';
import { capitalize } from './text';
import type { LocalRecipe } from './localDb';
import { slugify } from './recipeExport';
import { formatIngredientAmount, type DisplaySystem } from './measurement';

export type RecipePdfSource = Pick<
  LocalRecipe,
  'title' | 'instructions' | 'prepTime' | 'cookTime' | 'servings' | 'sourceUrl'
> & { ingredients?: { name: string; amount?: number; unit?: string }[] };

type Translate = (key: TranslationKey, values?: Record<string, string | number>) => string;

/** The text that goes into the PDF: only what is needed to cook the recipe. */
export type RecipePdfContent = {
  title: string;
  headings: { ingredients: string; instructions: string };
  facts: string[];
  ingredients: string[];
  steps: string[];
  source?: string;
};

export function recipePdfContent(
  recipe: RecipePdfSource,
  t: Translate,
  locale: string,
  system: DisplaySystem = 'original'
): RecipePdfContent {
  const minutes = (value: number) => t('detail.minutes', { minutes: value });
  const total =
    recipe.prepTime != null && recipe.cookTime != null ? recipe.prepTime + recipe.cookTime : null;
  const facts = [
    recipe.prepTime != null ? `${t('detail.stat.prep')}: ${minutes(recipe.prepTime)}` : null,
    recipe.cookTime != null ? `${t('detail.stat.cook')}: ${minutes(recipe.cookTime)}` : null,
    total != null ? `${t('detail.stat.total')}: ${minutes(total)}` : null,
    recipe.servings != null ? `${t('detail.stat.servings')}: ${recipe.servings}` : null,
  ].filter((fact): fact is string => fact !== null);

  const ingredients = (recipe.ingredients ?? [])
    .filter((ing) => ing.name?.trim())
    .map((ing) =>
      [formatIngredientAmount(ing, system, locale, t), capitalize(ing.name)]
        .filter(Boolean)
        .join(' ')
    );
  const steps = (recipe.instructions ?? []).map((step) => step.trim()).filter(Boolean);

  return {
    title: recipe.title.trim(),
    headings: { ingredients: t('detail.ingredients'), instructions: t('detail.instructions') },
    facts,
    ingredients,
    steps,
    source: recipe.sourceUrl ? `${t('recipe.source')}: ${recipe.sourceUrl}` : undefined,
  };
}

const FONT = 'NotoSans';
const MARGIN = 20;
const LINE = 0.45; // mm per point of font size, i.e. ~1.3 line height

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/** jsPDF's built-in fonts have no Polish letters, so the PDF embeds Noto Sans. */
async function embedFonts(doc: jsPDF) {
  for (const style of ['normal', 'bold'] as const) {
    const file = `NotoSans-${style === 'bold' ? 'Bold' : 'Regular'}.ttf`;
    const res = await fetch(`/fonts/${file}`);
    if (!res.ok) throw new Error(`Could not load ${file}`);
    doc.addFileToVFS(file, toBase64(await res.arrayBuffer()));
    doc.addFont(file, FONT, style);
  }
}

export function renderRecipePdf(doc: jsPDF, content: RecipePdfContent) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const width = pageWidth - MARGIN * 2;
  let y = MARGIN;

  const write = (text: string, size: number, opts: { bold?: boolean; indent?: number; prefix?: string; after?: number } = {}) => {
    const { bold = false, indent = 0, prefix, after = 1.5 } = opts;
    doc.setFont(FONT, bold ? 'bold' : 'normal');
    doc.setFontSize(size);
    const lineHeight = size * LINE;
    const lines: string[] = doc.splitTextToSize(text, width - indent);
    lines.forEach((line, index) => {
      if (y + lineHeight > pageHeight - MARGIN) {
        doc.addPage();
        y = MARGIN;
      }
      if (index === 0 && prefix) doc.text(prefix, MARGIN, y, { baseline: 'top' });
      doc.text(line, MARGIN + indent, y, { baseline: 'top' });
      y += lineHeight;
    });
    y += after;
  };

  write(content.title, 20, { bold: true, after: 2 });
  if (content.facts.length) write(content.facts.join('   ·   '), 10, { after: 4 });

  if (content.ingredients.length) {
    write(content.headings.ingredients, 14, { bold: true, after: 2 });
    content.ingredients.forEach((line) => write(line, 11, { indent: 5, prefix: '•', after: 0.8 }));
    y += 4;
  }

  if (content.steps.length) {
    write(content.headings.instructions, 14, { bold: true, after: 2 });
    content.steps.forEach((step, index) => write(step, 11, { indent: 8, prefix: `${index + 1}.`, after: 2 }));
    y += 2;
  }

  if (content.source) write(content.source, 9);
}

/** Builds a text-only A4 PDF of the recipe and downloads it. */
export async function downloadRecipePdf(
  recipe: RecipePdfSource,
  t: Translate,
  locale: string,
  system: DisplaySystem = 'original'
): Promise<void> {
  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  await embedFonts(doc);
  const content = recipePdfContent(recipe, t, locale, system);
  doc.setProperties({ title: content.title });
  renderRecipePdf(doc, content);
  doc.save(`${slugify(content.title) || 'recipe'}.pdf`);
}
