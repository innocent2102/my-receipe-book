import { AiProviderError } from './errors.js';

/**
 * What a model returns for a recipe source (web page text or cookbook photo). It is
 * deliberately close to the source - ingredient lines stay as written - so the same
 * deterministic parsers used for structured data turn it into a draft.
 */
export type AiRecipe = {
  isRecipe: boolean;
  /** Why the content is not a recipe; null when it is one. */
  notRecipeReason: string | null;
  title: string | null;
  description: string | null;
  /** One line per ingredient as written, e.g. "200 g flour". */
  ingredients: string[];
  instructions: string[];
  prepTimeMinutes: number | null;
  cookTimeMinutes: number | null;
  totalTimeMinutes: number | null;
  servings: number | null;
  /** Calories (kcal) of one serving, only when the content states them. */
  caloriesPerServing: number | null;
  tags: string[];
};

const nullable = (type: string, description: string) => ({ type: [type, 'null'], description });

/** JSON schema for structured outputs; strict mode needs every property listed as required. */
export const AI_RECIPE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: [
    'isRecipe',
    'notRecipeReason',
    'title',
    'description',
    'ingredients',
    'instructions',
    'prepTimeMinutes',
    'cookTimeMinutes',
    'totalTimeMinutes',
    'servings',
    'caloriesPerServing',
    'tags',
  ],
  properties: {
    isRecipe: {
      type: 'boolean',
      description: 'True only when the content contains a recipe with ingredients or preparation steps.',
    },
    notRecipeReason: nullable('string', 'Short reason when isRecipe is false, otherwise null.'),
    title: nullable('string', 'Recipe name as written in the content.'),
    description: nullable('string', 'One or two sentence summary taken from the content, or null.'),
    ingredients: {
      type: 'array',
      description: 'One entry per ingredient, exactly as written, including quantity and unit.',
      items: { type: 'string' },
    },
    instructions: {
      type: 'array',
      description: 'One entry per preparation step, without numbering.',
      items: { type: 'string' },
    },
    prepTimeMinutes: nullable('integer', 'Preparation time in minutes when stated.'),
    cookTimeMinutes: nullable('integer', 'Cooking or baking time in minutes when stated.'),
    totalTimeMinutes: nullable('integer', 'Total time in minutes when only a total is stated.'),
    servings: nullable('integer', 'Number of servings or portions when stated.'),
    caloriesPerServing: nullable(
      'integer',
      'Kilocalories (kcal) of one serving, only when the content states them; never estimate.'
    ),
    tags: {
      type: 'array',
      description: 'Up to 8 categories, cuisines or keywords named in the content.',
      items: { type: 'string' },
    },
  },
} as const;

const MAX_LIST = 100;
const MAX_TAGS = 8;
const MAX_MINUTES = 7 * 24 * 60;
const MAX_SERVINGS = 1000;
const MAX_SERVING_CALORIES = 20_000;

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

function lines(value: unknown, max: number): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map(text)
    .filter((line): line is string => line !== null)
    .slice(0, max);
}

function wholeNumber(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded > 0 && rounded <= max ? rounded : null;
}

/**
 * Validates model output. Structured outputs make the shape very likely, but the
 * values still come from untrusted page content, so everything is checked and capped.
 */
export function parseAiRecipe(raw: unknown): AiRecipe {
  let value = raw;
  if (typeof raw === 'string') {
    try {
      value = JSON.parse(raw);
    } catch {
      throw new AiProviderError('invalid_output', 'The model did not return valid JSON');
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AiProviderError('invalid_output', 'The model did not return a JSON object');
  }

  const node = value as Record<string, unknown>;
  if (typeof node.isRecipe !== 'boolean') {
    throw new AiProviderError('invalid_output', 'The model output has no isRecipe flag');
  }

  return {
    isRecipe: node.isRecipe,
    notRecipeReason: text(node.notRecipeReason),
    title: text(node.title),
    description: text(node.description),
    ingredients: lines(node.ingredients, MAX_LIST),
    instructions: lines(node.instructions, MAX_LIST),
    prepTimeMinutes: wholeNumber(node.prepTimeMinutes, MAX_MINUTES),
    cookTimeMinutes: wholeNumber(node.cookTimeMinutes, MAX_MINUTES),
    totalTimeMinutes: wholeNumber(node.totalTimeMinutes, MAX_MINUTES),
    servings: wholeNumber(node.servings, MAX_SERVINGS),
    caloriesPerServing: wholeNumber(node.caloriesPerServing, MAX_SERVING_CALORIES),
    tags: lines(node.tags, MAX_TAGS),
  };
}
