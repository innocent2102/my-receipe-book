import type { TranslationKey } from '../i18n/translations';

/**
 * Ingredient unit normalization and metric <-> US customary conversion.
 *
 * Everything is driven by the UNITS registry: each entry says what a unit measures, which
 * system it belongs to, how big it is in the base unit (grams or millilitres) and how it can
 * be spelled. Supporting a new unit or spelling only needs a new entry or alias here; the
 * OUTPUT_LADDERS decide which units a converted amount is expressed in.
 */

export type MeasurementSystem = 'metric' | 'us';
/** What the user wants to see: the recipe's own units or one measurement system. */
export type DisplaySystem = 'original' | MeasurementSystem;
export const DISPLAY_SYSTEMS: readonly DisplaySystem[] = ['metric', 'us', 'original'];

export type Dimension = 'mass' | 'volume' | 'count';

export type UnitDefinition = {
  id: string;
  dimension: Dimension;
  /**
   * `shared` units (spoons, pinches, cloves…) are used the same way in both systems, so
   * they are never converted away from.
   */
  system: MeasurementSystem | 'shared';
  /** Size in grams (mass) or millilitres (volume); absent for counted units. */
  toBase?: number;
  /** Spellings, matched case-insensitively and ignoring dots ("Tbsp.", "szt."). */
  aliases: string[];
  /** Translation key of the label shown for converted amounts. */
  label?: { key: string; plural: boolean };
};

const label = (key: string, plural = false) => ({ key, plural });

export const UNITS: readonly UnitDefinition[] = [
  // Metric mass
  { id: 'mg', dimension: 'mass', system: 'metric', toBase: 0.001, aliases: ['mg', 'milligram', 'milligrams', 'miligram', 'miligramy', 'miligramów'] },
  {
    id: 'g', dimension: 'mass', system: 'metric', toBase: 1, label: label('unit.g'),
    aliases: ['g', 'gr', 'gram', 'grams', 'gramme', 'grammes', 'gramy', 'gramów', 'grama', 'gramow'],
  },
  { id: 'dag', dimension: 'mass', system: 'metric', toBase: 10, aliases: ['dag', 'dkg', 'deka', 'dekagram', 'dekagramy', 'dekagramów', 'dekagrama'] },
  {
    id: 'kg', dimension: 'mass', system: 'metric', toBase: 1000, label: label('unit.kg'),
    aliases: ['kg', 'kilo', 'kilos', 'kilogram', 'kilograms', 'kilogramy', 'kilogramów', 'kilograma', 'kilogramow'],
  },
  // US customary mass
  { id: 'oz', dimension: 'mass', system: 'us', toBase: 28.349523125, label: label('unit.oz'), aliases: ['oz', 'ounce', 'ounces', 'uncja', 'uncje', 'uncji'] },
  { id: 'lb', dimension: 'mass', system: 'us', toBase: 453.59237, label: label('unit.lb'), aliases: ['lb', 'lbs', 'pound', 'pounds', 'funt', 'funty', 'funtów', 'funta'] },
  // Metric volume
  {
    id: 'ml', dimension: 'volume', system: 'metric', toBase: 1, label: label('unit.ml'),
    aliases: ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres', 'mililitr', 'mililitry', 'mililitrów', 'mililitra'],
  },
  { id: 'cl', dimension: 'volume', system: 'metric', toBase: 10, aliases: ['cl', 'centiliter', 'centiliters', 'centilitre', 'centilitres', 'centylitr'] },
  { id: 'dl', dimension: 'volume', system: 'metric', toBase: 100, aliases: ['dl', 'deciliter', 'deciliters', 'decilitre', 'decilitres', 'decylitr', 'decylitry'] },
  {
    id: 'l', dimension: 'volume', system: 'metric', toBase: 1000, label: label('unit.l'),
    aliases: ['l', 'lt', 'liter', 'liters', 'litre', 'litres', 'litr', 'litry', 'litrów', 'litra'],
  },
  { id: 'szklanka', dimension: 'volume', system: 'metric', toBase: 250, aliases: ['szklanka', 'szklanki', 'szklanek', 'szklankę', 'szkl'] },
  // US customary volume
  { id: 'fl-oz', dimension: 'volume', system: 'us', toBase: 29.5735295625, aliases: ['fl oz', 'floz', 'fluid ounce', 'fluid ounces'] },
  {
    id: 'cup', dimension: 'volume', system: 'us', toBase: 236.5882365, label: label('unit.cup', true),
    aliases: ['cup', 'cups', 'kubek', 'kubki', 'kubków', 'kubka'],
  },
  { id: 'pint', dimension: 'volume', system: 'us', toBase: 473.176473, aliases: ['pt', 'pint', 'pints', 'pinta', 'pinty'] },
  { id: 'qt', dimension: 'volume', system: 'us', toBase: 946.352946, label: label('unit.qt', true), aliases: ['qt', 'quart', 'quarts', 'kwarta', 'kwarty'] },
  { id: 'gal', dimension: 'volume', system: 'us', toBase: 3785.411784, label: label('unit.gal', true), aliases: ['gal', 'gallon', 'gallons', 'galon', 'galony'] },
  // Spoons are kitchen measures in both systems (US and metric spoons differ by under 2%).
  {
    id: 'tsp', dimension: 'volume', system: 'shared', toBase: 4.92892159375, label: label('unit.tsp', true),
    aliases: ['tsp', 'tsps', 'teaspoon', 'teaspoons', 'łyżeczka', 'łyżeczki', 'łyżeczek', 'łyżeczkę', 'lyzeczka', 'lyzeczki', 'lyzeczek'],
  },
  {
    id: 'tbsp', dimension: 'volume', system: 'shared', toBase: 14.78676478125, label: label('unit.tbsp', true),
    aliases: ['tbsp', 'tbsps', 'tbs', 'tablespoon', 'tablespoons', 'łyżka', 'łyżki', 'łyżek', 'łyżkę', 'łyż', 'lyzka', 'lyzki', 'lyzek'],
  },
  // Counted units: recognised so they normalise, never converted.
  { id: 'pinch', dimension: 'count', system: 'shared', aliases: ['pinch', 'pinches', 'szczypta', 'szczypty', 'szczyptę', 'szczypt'] },
  { id: 'clove', dimension: 'count', system: 'shared', aliases: ['clove', 'cloves', 'ząbek', 'ząbki', 'ząbków', 'zabek', 'zabki'] },
  { id: 'piece', dimension: 'count', system: 'shared', aliases: ['piece', 'pieces', 'pc', 'pcs', 'szt', 'sztuka', 'sztuki', 'sztuk'] },
  { id: 'slice', dimension: 'count', system: 'shared', aliases: ['slice', 'slices', 'plasterek', 'plasterki', 'plasterków'] },
  { id: 'can', dimension: 'count', system: 'shared', aliases: ['can', 'cans', 'tin', 'tins', 'puszka', 'puszki', 'puszek', 'puszkę'] },
  { id: 'package', dimension: 'count', system: 'shared', aliases: ['package', 'packages', 'pack', 'packs', 'pkg', 'opakowanie', 'opakowania', 'opakowań', 'opak'] },
  { id: 'bunch', dimension: 'count', system: 'shared', aliases: ['bunch', 'bunches', 'pęczek', 'pęczki', 'peczek'] },
  { id: 'handful', dimension: 'count', system: 'shared', aliases: ['handful', 'handfuls', 'garść', 'garści', 'garsc'] },
  { id: 'cube', dimension: 'count', system: 'shared', aliases: ['cube', 'cubes', 'kostka', 'kostki', 'kostek'] },
];

/** "Tbsp.", " fl.  oz " and "SZT." all reduce to the same lookup key. */
function unitKey(raw: string): string {
  return raw.toLocaleLowerCase().replace(/\./g, ' ').replace(/\s+/g, ' ').trim();
}

const UNIT_BY_ALIAS = new Map<string, UnitDefinition>();
const UNIT_BY_ID = new Map<string, UnitDefinition>();
for (const unit of UNITS) {
  UNIT_BY_ID.set(unit.id, unit);
  for (const alias of unit.aliases) {
    const key = unitKey(alias);
    if (UNIT_BY_ALIAS.has(key)) throw new Error(`Duplicate unit alias "${alias}"`);
    UNIT_BY_ALIAS.set(key, unit);
  }
}

/** The known unit a free-text unit refers to, or undefined for anything unrecognised. */
export function normalizeUnit(raw: string | null | undefined): UnitDefinition | undefined {
  if (!raw) return undefined;
  return UNIT_BY_ALIAS.get(unitKey(raw));
}

export type IngredientInput = { name: string; amount?: number | null; unit?: string | null };

export type NormalizedIngredient = {
  name: string;
  /** 0 when the row has no usable amount ("salt to taste"). */
  amount: number;
  /** The unit as typed, trimmed. */
  unitText: string;
  /** The recognised unit, if any. */
  unit?: UnitDefinition;
};

/** Cleans up one ingredient row and recognises its unit. */
export function normalizeIngredient(ingredient: IngredientInput): NormalizedIngredient {
  const amount = typeof ingredient.amount === 'number' && Number.isFinite(ingredient.amount) && ingredient.amount > 0
    ? ingredient.amount
    : 0;
  const unitText = (ingredient.unit ?? '').trim();
  return {
    name: (ingredient.name ?? '').replace(/\s+/g, ' ').trim(),
    amount,
    unitText,
    unit: normalizeUnit(unitText),
  };
}

/**
 * Units a converted amount may be expressed in, smallest first. The largest unit whose
 * size the amount reaches is used, so 1500 g becomes 1.5 kg and 30 ml becomes 2 tbsp.
 */
const OUTPUT_LADDERS: Record<MeasurementSystem, Record<'mass' | 'volume', string[]>> = {
  metric: { mass: ['g', 'kg'], volume: ['ml', 'l'] },
  us: { mass: ['oz', 'lb'], volume: ['tsp', 'tbsp', 'cup', 'qt', 'gal'] },
};

/** Up to this many cups stay in cups; above it quarts read better. */
const MAX_CUPS = 4;

function pickOutputUnit(baseAmount: number, system: MeasurementSystem, dimension: 'mass' | 'volume'): UnitDefinition {
  const ladder = OUTPUT_LADDERS[system][dimension].map((id) => UNIT_BY_ID.get(id)!);
  let chosen = ladder[0];
  for (const unit of ladder) {
    let threshold = unit.toBase!;
    // A quarter cup is the smallest amount US recipes write in cups.
    if (unit.id === 'cup') threshold = unit.toBase! / 4;
    if (unit.id === 'qt') threshold = UNIT_BY_ID.get('cup')!.toBase! * MAX_CUPS;
    if (baseAmount >= threshold * 0.999) chosen = unit;
  }
  return chosen;
}

export type ConvertedAmount = {
  amount: number;
  unit: UnitDefinition;
  system: MeasurementSystem;
};

/**
 * Converts an amount to the target system. Returns null when nothing should change:
 * no amount, an unknown or counted unit, a spoon, or a unit already in that system.
 */
export function convertAmount(
  amount: number,
  rawUnit: string | null | undefined,
  target: DisplaySystem
): ConvertedAmount | null {
  if (target === 'original' || !(amount > 0) || !Number.isFinite(amount)) return null;
  const unit = normalizeUnit(rawUnit);
  if (!unit || unit.dimension === 'count' || unit.toBase == null) return null;
  if (unit.system === 'shared' || unit.system === target) return null;

  const base = amount * unit.toBase;
  const output = pickOutputUnit(base, target, unit.dimension);
  return { amount: base / output.toBase!, unit: output, system: target };
}

/** True when the unit would change in at least one measurement system. */
export function isConvertibleUnit(rawUnit: string | null | undefined): boolean {
  return convertAmount(1, rawUnit, 'metric') !== null || convertAmount(1, rawUnit, 'us') !== null;
}

const FRACTIONS: [value: number, glyph: string][] = [
  [0, ''],
  [1 / 8, '⅛'],
  [1 / 4, '¼'],
  [1 / 3, '⅓'],
  [3 / 8, '⅜'],
  [1 / 2, '½'],
  [5 / 8, '⅝'],
  [2 / 3, '⅔'],
  [3 / 4, '¾'],
  [7 / 8, '⅞'],
  [1, ''],
];

/** US amounts read as kitchen fractions: 1.49 -> { value: 1.5, text: "1 ½" }. */
export function roundUsAmount(amount: number, locale: string): { value: number; text: string } {
  const format = (value: number) => value.toLocaleString(locale, { useGrouping: false });
  if (amount >= 10) {
    const value = Math.round(amount);
    return { value, text: format(value) };
  }
  let whole = Math.floor(amount);
  const remainder = amount - whole;
  let [fraction, glyph] = FRACTIONS.reduce((best, candidate) =>
    Math.abs(candidate[0] - remainder) < Math.abs(best[0] - remainder) ? candidate : best
  );
  if (fraction === 1) {
    whole += 1;
    fraction = 0;
    glyph = '';
  }
  // Never round a real amount down to nothing.
  if (whole === 0 && fraction === 0) [fraction, glyph] = FRACTIONS[1];
  const value = whole + fraction;
  const text = whole === 0 ? glyph : glyph ? `${format(whole)} ${glyph}` : format(whole);
  return { value, text };
}

/** Metric amounts rounded to what a kitchen scale or jug can show: 453.6 g -> 455 g. */
export function roundMetricAmount(amount: number): number {
  if (amount < 1) return Number(amount.toPrecision(2));
  if (amount < 10) return Math.round(amount * 10) / 10;
  if (amount < 100) return Math.round(amount);
  if (amount < 1000) return Math.round(amount / 5) * 5;
  return Math.round(amount / 10) * 10;
}

type Translate = (key: TranslationKey) => string;

function pluralCategory(amount: number, locale: string): string {
  // English says "½ cup", although plural rules would pick "cups" for any non-integer.
  if (locale.startsWith('en') && amount > 0 && amount < 1) return 'one';
  return new Intl.PluralRules(locale).select(amount);
}

function unitLabel(unit: UnitDefinition, amount: number, locale: string, t: Translate): string {
  if (!unit.label) return unit.id;
  const key = unit.label.plural ? `${unit.label.key}.${pluralCategory(amount, locale)}` : unit.label.key;
  return t(key as TranslationKey);
}

/**
 * The amount and unit as shown next to an ingredient, e.g. "1 ½ cups" or "455 g".
 * Amounts that are not converted keep the recipe's own unit text.
 */
export function formatIngredientAmount(
  ingredient: { amount?: number | null; unit?: string | null },
  target: DisplaySystem,
  locale: string,
  t: Translate
): string {
  const amount = typeof ingredient.amount === 'number' && Number.isFinite(ingredient.amount) ? ingredient.amount : 0;
  const unitText = (ingredient.unit ?? '').trim();
  const converted = convertAmount(amount, unitText, target);

  if (!converted) {
    const quantity = amount
      ? new Intl.NumberFormat(locale, { maximumSignificantDigits: 8, useGrouping: false }).format(amount)
      : '';
    return [quantity, unitText].filter((part) => part !== '').join(' ');
  }

  if (converted.system === 'us') {
    const { value, text } = roundUsAmount(converted.amount, locale);
    return `${text} ${unitLabel(converted.unit, value, locale, t)}`;
  }
  const value = roundMetricAmount(converted.amount);
  const text = new Intl.NumberFormat(locale, { maximumFractionDigits: 3, useGrouping: false }).format(value);
  return `${text} ${unitLabel(converted.unit, value, locale, t)}`;
}
