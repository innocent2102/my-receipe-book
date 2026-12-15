import type { AiRecipe } from '../recipeAi/recipeSchema.js';
import { ImportError } from './fetchPage.js';
import { extractRecipeFromMarkup } from './htmlHeuristics.js';
import { parseIngredientLines } from './ingredientParser.js';
import { extractRecipeMicrodata, localName, scanJsonLd, type JsonLdScan } from './microdata.js';

/** The draft handed back to the user for review; mirrors RecipeInput. */
export type RecipeDraft = {
  title: string;
  description?: string;
  ingredients: { name: string; amount: number; unit: string }[];
  instructions: string[];
  prepTime?: number;
  cookTime?: number;
  servings?: number;
  /** Kilocalories of one serving, when the source states them. */
  calories?: number;
  tags?: string[];
  videoUrl?: string;
  imageUrl?: string;
  sourceUrl: string;
  /** Who published the recipe: the website's or the YouTube channel's name. */
  sourceName?: string;
};

const MAX_TAGS = 8;
const MAX_SOURCE_NAME = 200;
const MAX_INGREDIENTS = 100;
const MAX_INSTRUCTIONS = 100;
const MAX_TEXT = 2000;

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

function decodeEntities(text: string): string {
  return text
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, code: string) => String.fromCodePoint(parseInt(code, 16)))
    .replace(/&([a-z]+);/gi, (match, name: string) => ENTITIES[name.toLowerCase()] ?? match);
}

/** Recipe text frequently arrives as HTML fragments; keep only the words. */
function toText(value: unknown): string {
  if (typeof value === 'number') return String(value);
  if (typeof value !== 'string') return '';
  return decodeEntities(value.replace(/<[^>]*>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT);
}

function asArray(value: unknown): unknown[] {
  if (Array.isArray(value)) return value;
  return value === undefined || value === null ? [] : [value];
}

/** Schema.org `@type` may be a string or an array, bare (`Recipe`), prefixed or a full URL. */
function hasType(node: Record<string, unknown>, type: string): boolean {
  return asArray(node['@type']).some(
    (t) => typeof t === 'string' && localName(t).toLowerCase() === type.toLowerCase()
  );
}

/** Walks JSON-LD (including `@graph`, list items and nested arrays) for the first Recipe node. */
function findRecipeNode(value: unknown, depth = 0): Record<string, unknown> | null {
  if (depth > 6 || value === null || typeof value !== 'object') return null;

  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findRecipeNode(entry, depth + 1);
      if (found) return found;
    }
    return null;
  }

  const node = value as Record<string, unknown>;
  if (hasType(node, 'Recipe')) return node;

  for (const key of ['@graph', 'mainEntity', 'mainEntityOfPage', 'itemListElement', 'item']) {
    const found = findRecipeNode(node[key], depth + 1);
    if (found) return found;
  }

  return null;
}

/** "PT1H30M" / "PT1.5H" / "P1DT2H" -> minutes. Also tolerates plain numbers. */
function isoDurationToMinutes(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return Math.round(value);
  if (typeof value !== 'string') return undefined;

  const text = value.trim().replace(/,/g, '.');
  const n = '(\\d+(?:\\.\\d+)?)';
  const match = text.match(
    new RegExp(`^P(?:${n}W)?(?:${n}D)?(?:T(?:${n}H)?(?:${n}M)?(?:${n}S)?)?$`, 'i')
  );
  if (!match) {
    const plain = Number(text);
    return Number.isFinite(plain) && plain > 0 ? Math.round(plain) : undefined;
  }

  const [weeks, days, hours, mins, secs] = match.slice(1).map((part) => Number(part ?? 0));
  const minutes = Math.round(
    weeks * 7 * 24 * 60 + days * 24 * 60 + hours * 60 + mins + secs / 60
  );
  return minutes > 0 ? minutes : undefined;
}

function parseServings(value: unknown): number | undefined {
  for (const entry of asArray(value)) {
    const text = toText(entry);
    const match = text.match(/\d+/);
    if (match) {
      const servings = Number(match[0]);
      if (servings > 0 && servings <= 1000) return servings;
    }
  }
  return undefined;
}

const MAX_SERVING_CALORIES = 20_000;
const KJ_PER_KCAL = 4.184;

/**
 * "240 kcal" / "240 calories" / "1004 kJ" / 240 -> kilocalories of one serving. Values
 * in kilojoules are converted; anything implausible is dropped.
 */
export function parseCalories(value: unknown): number | undefined {
  for (const entry of asArray(value)) {
    const text = toText(entry).replace(/(\d)[\s.](?=\d{3}\b)/g, '$1').replace(',', '.');
    const match = text.match(/(\d+(?:\.\d+)?)\s*(kj|kilojoules?)?/i);
    if (!match) continue;
    const amount = Number(match[1]) / (match[2] ? KJ_PER_KCAL : 1);
    const kcal = Math.round(amount);
    if (kcal > 0 && kcal <= MAX_SERVING_CALORIES) return kcal;
  }
  return undefined;
}

/** Schema.org NutritionInformation: { calories: "240 kcal" }, possibly as an array. */
function nutritionCalories(value: unknown): number | undefined {
  for (const entry of asArray(value)) {
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      const calories = parseCalories((entry as Record<string, unknown>).calories);
      if (calories !== undefined) return calories;
    }
  }
  return undefined;
}

/**
 * Flattens HowToStep / HowToSection / plain strings into a list of steps. A section's
 * name ("For the sauce") is kept as a prefix on its first step, since steps are flat.
 */
function parseInstructions(value: unknown, depth = 0): string[] {
  if (depth > 4) return [];

  const steps: string[] = [];
  for (const entry of asArray(value)) {
    if (typeof entry === 'string') {
      // A single blob is often newline-separated steps, so split before collapsing space.
      steps.push(...entry.split(/\n+/).map((part) => toText(part)).filter(Boolean));
      continue;
    }

    if (entry && typeof entry === 'object') {
      const node = entry as Record<string, unknown>;
      if (node.itemListElement) {
        const sectionSteps = parseInstructions(node.itemListElement, depth + 1);
        const heading = hasType(node, 'HowToSection') ? toText(node.name) : '';
        if (heading && sectionSteps.length > 0) {
          sectionSteps[0] = `${heading.replace(/[:.]\s*$/, '')}: ${sectionSteps[0]}`;
        }
        steps.push(...sectionSteps);
        continue;
      }
      const text = toText(node.text ?? node.name ?? node.description);
      if (text) steps.push(text);
    }
  }

  return steps.filter((step) => step !== '').slice(0, MAX_INSTRUCTIONS);
}

/** Tags may be plain text or objects such as DefinedTerm / Thing with a `name`. */
function labelOf(entry: unknown): string {
  if (entry && typeof entry === 'object') {
    const node = entry as Record<string, unknown>;
    return toText(node.name ?? node.termCode ?? node['@value']);
  }
  return toText(entry);
}

function collectTags(values: unknown[]): string[] {
  const tags = new Set<string>();
  for (const entry of values) {
    for (const part of labelOf(entry).split(',')) {
      const tag = part.trim();
      if (tag && tag.length <= 40) tags.add(tag);
      if (tags.size >= MAX_TAGS) break;
    }
    if (tags.size >= MAX_TAGS) break;
  }
  return [...tags];
}

/** Only YouTube links survive; anything else is dropped by the recipe normalizer. */
function parseVideoUrl(value: unknown): string | undefined {
  for (const entry of asArray(value)) {
    const candidates =
      typeof entry === 'string'
        ? [entry]
        : entry && typeof entry === 'object'
          ? ['embedUrl', 'contentUrl', 'url'].map((key) => (entry as Record<string, unknown>)[key])
          : [];
    for (const raw of candidates) {
      const candidate = typeof raw === 'string' ? raw.trim() : '';
      if (/youtube\.com|youtu\.be/i.test(candidate)) return candidate;
    }
  }
  return undefined;
}

/**
 * Recipe photo. Schema.org allows a plain URL, an ImageObject or a list of either,
 * so every shape is tried before giving up. Relative paths are resolved against the page.
 */
/** A publisher is a name or an Organization/Person node (possibly a list of them). */
function parseSourceName(value: unknown): string | undefined {
  for (const entry of asArray(value)) {
    const name =
      entry && typeof entry === 'object' ? toText((entry as Record<string, unknown>).name) : toText(entry);
    if (name) return name.slice(0, MAX_SOURCE_NAME);
  }
  return undefined;
}

function parseImageUrl(value: unknown, sourceUrl: string): string | undefined {
  for (const entry of asArray(value)) {
    let candidate = '';
    if (typeof entry === 'string') {
      candidate = entry.trim();
    } else if (entry && typeof entry === 'object') {
      const node = entry as Record<string, unknown>;
      const url = node.url ?? node.contentUrl ?? node['@id'];
      candidate = typeof url === 'string' ? url.trim() : '';
    }
    if (!candidate) continue;

    try {
      const resolved = new URL(decodeEntities(candidate), sourceUrl);
      if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
        return resolved.toString();
      }
    } catch {
      // Not a usable address - keep looking.
    }
  }
  return undefined;
}

/** Which strategy produced a draft. */
export type ExtractionMethod = 'json-ld' | 'microdata' | 'markup';

/** One strategy's verdict on a page; rejected attempts say why, for the import logs. */
export type ExtractionAttempt = {
  method: ExtractionMethod;
  outcome: 'succeeded' | 'rejected';
  reason?: string;
  details?: Record<string, unknown>;
};

/** Facts about the page that explain why a strategy did or did not find a recipe. */
export type PageDiagnostics = {
  htmlBytes: number;
  title?: string;
  lang?: string;
  jsonLdBlocks: number;
  invalidJsonLdBlocks: number;
  /** Distinct schema.org types published in JSON-LD (e.g. Article, BreadcrumbList). */
  schemaTypes: string[];
  hasOpenGraphImage: boolean;
};

/** How complete a successful draft is - shows where the extractors can improve. */
export type DraftQuality = {
  ingredientCount: number;
  instructionCount: number;
  /** Lines the ingredient parser could not split into amount/unit/name. */
  ingredientsWithoutQuantity: number;
  ingredientsWithoutQuantitySample: string[];
  missingFields: string[];
};

export type PageAnalysis = {
  draft: RecipeDraft | null;
  method?: ExtractionMethod;
  attempts: ExtractionAttempt[];
  page: PageDiagnostics;
  imageSource?: 'structured' | 'open-graph';
};

type TierResult = { draft: RecipeDraft } | { reason: string; details?: Record<string, unknown> };

const MAX_SCHEMA_TYPES = 20;
const MAX_SAMPLE = 20;
const MAX_FIELD_NAMES = 40;

/** Shared tail of all extractors: a total-only time still has to add up correctly. */
function buildDraft(parts: {
  title: string;
  description?: string;
  ingredientLines: string[];
  instructions: string[];
  prepTime?: number;
  cookTime?: number;
  totalTime?: number;
  servings?: number;
  calories?: number;
  tags: string[];
  videoUrl?: string;
  imageUrl?: string;
  sourceUrl: string;
  sourceName?: string;
}): TierResult {
  const ingredients = parseIngredientLines(parts.ingredientLines.slice(0, MAX_INGREDIENTS));
  // A title alone is not a recipe; rejecting lets the next extractor try the page.
  if (ingredients.length === 0 && parts.instructions.length === 0) {
    return {
      reason: 'no_ingredients_or_instructions',
      details: {
        title: parts.title,
        ingredientLines: parts.ingredientLines.length,
        instructions: parts.instructions.length,
      },
    };
  }

  return {
    draft: {
      title: parts.title,
      description: parts.description || undefined,
      ingredients,
      instructions: parts.instructions,
      prepTime: parts.prepTime,
      // Only a total time was published: record it as cook time so the totals still add up.
      cookTime: parts.cookTime ?? (parts.prepTime === undefined ? parts.totalTime : undefined),
      servings: parts.servings,
      calories: parts.calories,
      tags: parts.tags.length > 0 ? parts.tags : undefined,
      videoUrl: parts.videoUrl,
      imageUrl: parts.imageUrl,
      sourceUrl: parts.sourceUrl,
      sourceName: parts.sourceName,
    },
  };
}

function draftFromJsonLd(blocks: unknown[], sourceUrl: string): TierResult {
  if (blocks.length === 0) return { reason: 'no_json_ld' };

  let node: Record<string, unknown> | null = null;
  for (const block of blocks) {
    node = findRecipeNode(block);
    if (node) break;
  }
  if (!node) return { reason: 'no_recipe_node', details: { blocks: blocks.length } };

  const title = toText(node.name ?? node.headline);
  if (!title) {
    return { reason: 'missing_title', details: { fields: Object.keys(node).slice(0, MAX_FIELD_NAMES) } };
  }

  return buildDraft({
    title,
    description: toText(node.description),
    ingredientLines: [...asArray(node.recipeIngredient), ...asArray(node.ingredients)]
      .map((entry) => toText(entry))
      .filter((line) => line !== ''),
    instructions: parseInstructions(node.recipeInstructions),
    prepTime: isoDurationToMinutes(node.prepTime),
    cookTime: isoDurationToMinutes(node.cookTime),
    totalTime: isoDurationToMinutes(node.totalTime),
    servings: parseServings(node.recipeYield),
    calories: nutritionCalories(node.nutrition),
    tags: collectTags([
      ...asArray(node.recipeCategory),
      ...asArray(node.recipeCuisine),
      ...asArray(node.keywords),
    ]),
    videoUrl: parseVideoUrl(node.video),
    imageUrl: parseImageUrl(node.image ?? node.thumbnailUrl, sourceUrl),
    sourceUrl,
    sourceName: parseSourceName(node.publisher),
  });
}

function draftFromMicrodata(html: string, sourceUrl: string): TierResult {
  const props = extractRecipeMicrodata(html);
  if (!props) return { reason: 'no_recipe_scope' };

  const first = (key: string) => props[key]?.[0];
  const title = toText(first('name'));
  if (!title) {
    return { reason: 'missing_title', details: { fields: Object.keys(props).slice(0, MAX_FIELD_NAMES) } };
  }

  const rawSteps = props.recipeInstructions ?? [];
  const ingredientLines = (props.recipeIngredient ?? props.ingredients ?? [])
    .map((entry) => toText(entry))
    .filter((line) => line !== '');

  const instructions =
    rawSteps.length === 1
      ? parseInstructions(rawSteps[0])
      : rawSteps
          .flatMap((step) => step.split('\n').map((line) => toText(line)))
          .filter(Boolean)
          .slice(0, MAX_INSTRUCTIONS);

  // Sites that tag a whole article as `recipeInstructions` repeat the ingredient list
  // inside it; drop those lines so the steps stay readable.
  const ingredientSet = new Set(ingredientLines.map((line) => line.toLowerCase()));

  return buildDraft({
    title,
    description: toText(first('description')),
    ingredientLines,
    instructions: instructions.filter((step) => !ingredientSet.has(step.toLowerCase())),
    prepTime: isoDurationToMinutes(first('prepTime')),
    cookTime: isoDurationToMinutes(first('cookTime')),
    totalTime: isoDurationToMinutes(first('totalTime')),
    servings: parseServings(props.recipeYield),
    calories: parseCalories(props.nutrition ?? props.calories),
    tags: collectTags([
      ...(props.recipeCategory ?? []),
      ...(props.recipeCuisine ?? []),
      ...(props.keywords ?? []),
    ]),
    videoUrl: parseVideoUrl(props.video),
    imageUrl: parseImageUrl(props.image ?? props.thumbnailUrl, sourceUrl),
    sourceUrl,
    sourceName: parseSourceName(props.publisher),
  });
}

/** Falls back to the page's own markup for sites that publish no structured data. */
function draftFromMarkup(html: string, sourceUrl: string): TierResult {
  const found = extractRecipeFromMarkup(html);
  if (!found) return { reason: 'no_recipe_markup' };

  return buildDraft({
    title: found.title,
    description: found.description,
    ingredientLines: found.ingredientLines,
    instructions: found.instructions.slice(0, MAX_INSTRUCTIONS),
    servings: found.servings,
    calories: found.calories,
    tags: [],
    imageUrl: parseImageUrl(found.imageUrl, sourceUrl),
    sourceUrl,
    sourceName: pageSiteName(html),
  });
}

/** Collects every `@type` published in JSON-LD, so logs show what the page did describe. */
function collectSchemaTypes(value: unknown, found: Set<string>, depth = 0): void {
  if (depth > 6 || found.size >= MAX_SCHEMA_TYPES || value === null || typeof value !== 'object') {
    return;
  }
  if (Array.isArray(value)) {
    for (const entry of value) collectSchemaTypes(entry, found, depth + 1);
    return;
  }
  const node = value as Record<string, unknown>;
  for (const type of asArray(node['@type'])) {
    if (typeof type === 'string' && found.size < MAX_SCHEMA_TYPES) found.add(localName(type));
  }
  for (const child of Object.values(node)) collectSchemaTypes(child, found, depth + 1);
}

function describePage(html: string, scan: JsonLdScan): PageDiagnostics {
  const schemaTypes = new Set<string>();
  collectSchemaTypes(scan.blocks, schemaTypes);
  const title = toText(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1]).slice(0, 200);

  return {
    htmlBytes: Buffer.byteLength(html),
    title: title || undefined,
    lang: html.match(/<html[^>]*\slang=["']?([\w-]+)/i)?.[1],
    jsonLdBlocks: scan.total,
    invalidJsonLdBlocks: scan.invalid,
    schemaTypes: [...schemaTypes],
    hasOpenGraphImage: readOpenGraphImage(html) !== undefined,
  };
}

/**
 * Maps a page to our draft shape, preferring JSON-LD, then microdata, then the page's
 * own markup, and records why each strategy did or did not match. A null draft is the
 * point where an AI extractor takes over.
 */
export function analyzeRecipePage(html: string, sourceUrl: string): PageAnalysis {
  const scan = scanJsonLd(html);
  const page = describePage(html, scan);
  const attempts: ExtractionAttempt[] = [];
  const tiers: [ExtractionMethod, () => TierResult][] = [
    ['json-ld', () => draftFromJsonLd(scan.blocks, sourceUrl)],
    ['microdata', () => draftFromMicrodata(html, sourceUrl)],
    ['markup', () => draftFromMarkup(html, sourceUrl)],
  ];

  for (const [method, run] of tiers) {
    const result = run();
    if (!('draft' in result)) {
      attempts.push({ method, outcome: 'rejected', reason: result.reason, details: result.details });
      continue;
    }

    attempts.push({ method, outcome: 'succeeded' });
    const { draft } = result;
    let imageSource: PageAnalysis['imageSource'] = draft.imageUrl ? 'structured' : undefined;
    // Structured data does not always name a photo, but the page's social preview does.
    if (!draft.imageUrl) {
      draft.imageUrl = parseImageUrl(readOpenGraphImage(html), sourceUrl);
      if (draft.imageUrl) imageSource = 'open-graph';
    }
    draft.sourceName ??= pageSiteName(html);
    return { draft, method, attempts, page, imageSource };
  }

  return { draft: null, attempts, page };
}

/** Convenience wrapper when only the draft matters. */
export function extractRecipeDraft(html: string, sourceUrl: string): RecipeDraft | null {
  return analyzeRecipePage(html, sourceUrl).draft;
}

/** Measures how much of a draft was filled in, to spot weak extraction in the logs. */
export function assessDraft(draft: RecipeDraft): DraftQuality {
  const withoutQuantity = draft.ingredients.filter((item) => item.amount === 0 && !item.unit);
  const missingFields = [
    !draft.description && 'description',
    draft.prepTime === undefined && draft.cookTime === undefined && 'time',
    draft.servings === undefined && 'servings',
    !draft.imageUrl && 'imageUrl',
    !draft.tags?.length && 'tags',
    draft.ingredients.length === 0 && 'ingredients',
    draft.instructions.length === 0 && 'instructions',
  ].filter((field): field is string => Boolean(field));

  return {
    ingredientCount: draft.ingredients.length,
    instructionCount: draft.instructions.length,
    ingredientsWithoutQuantity: withoutQuantity.length,
    ingredientsWithoutQuantitySample: withoutQuantity.slice(0, MAX_SAMPLE).map((item) => item.name),
    missingFields,
  };
}

function readOpenGraphImage(html: string): string | undefined {
  const match = html.match(
    /<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*>/i
  );
  return match?.[0].match(/content=["']([^"']+)["']/i)?.[1];
}

/** The site's own name from its social preview (og:site_name), e.g. "BBC Good Food". */
export function pageSiteName(html: string): string | undefined {
  const match = html.match(/<meta[^>]+(?:property|name)=["']og:site_name["'][^>]*>/i);
  const name = toText(match?.[0].match(/content=["']([^"']+)["']/i)?.[1]);
  return name ? name.slice(0, MAX_SOURCE_NAME) : undefined;
}

/** The page's social preview photo (og:image / twitter:image), resolved to an absolute URL. */
export function pageImageUrl(html: string, sourceUrl: string): string | undefined {
  return parseImageUrl(readOpenGraphImage(html), sourceUrl);
}

/**
 * Turns a model answer into a draft through the same parsers as structured data, so
 * ingredient lines are split into amount/unit/name exactly like an imported recipe.
 * Returns null when the answer holds no ingredients and no steps.
 */
export function draftFromAiRecipe(
  recipe: AiRecipe,
  sourceUrl: string,
  imageUrl?: string,
  sourceName?: string
): RecipeDraft | null {
  const result = buildDraft({
    title: toText(recipe.title ?? '') || 'Untitled recipe',
    description: toText(recipe.description ?? ''),
    ingredientLines: recipe.ingredients.map((line) => toText(line)).filter(Boolean),
    instructions: recipe.instructions
      .map((step) => toText(step))
      .filter(Boolean)
      .slice(0, MAX_INSTRUCTIONS),
    prepTime: recipe.prepTimeMinutes ?? undefined,
    cookTime: recipe.cookTimeMinutes ?? undefined,
    totalTime: recipe.totalTimeMinutes ?? undefined,
    servings: recipe.servings ?? undefined,
    calories: recipe.caloriesPerServing ?? undefined,
    tags: collectTags(recipe.tags),
    imageUrl,
    sourceUrl,
    sourceName,
  });
  return 'draft' in result ? result.draft : null;
}

/** Thrown when a page simply has no machine-readable recipe on it. */
export function noRecipeFound(details: Record<string, unknown> = {}): ImportError {
  return new ImportError('No recipe was found on that page', 422, 'no_recipe_found', details);
}
