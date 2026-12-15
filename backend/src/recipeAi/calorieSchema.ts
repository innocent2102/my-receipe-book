import { AiProviderError } from './errors.js';

/** What the model answers when asked for the calories of a recipe. */
export type AiCalorieEstimate = {
  /** Kilocalories of the whole recipe, every ingredient included; null when it cannot tell. */
  totalCalories: number | null;
  /** How many servings the recipe makes - as stated, or the model's best guess. */
  servings: number | null;
};

/** JSON schema for structured outputs; strict mode needs every property listed as required. */
export const AI_CALORIE_JSON_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['totalCalories', 'servings'],
  properties: {
    totalCalories: {
      type: ['integer', 'null'],
      description:
        'Estimated kilocalories (kcal) of the whole recipe, all ingredients together. Null only when the ingredients are not food.',
    },
    servings: {
      type: ['integer', 'null'],
      description:
        'Number of servings: the stated number when given, otherwise a realistic estimate for this dish.',
    },
  },
} as const;

/** A recipe for a big party can be large, but not this large. */
export const MAX_RECIPE_CALORIES = 100_000;
const MAX_SERVINGS = 1000;

function wholeNumber(value: unknown, max: number): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  return rounded > 0 && rounded <= max ? rounded : null;
}

/** Validates model output; the values are untrusted, so implausible numbers become null. */
export function parseAiCalorieEstimate(raw: unknown): AiCalorieEstimate {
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
  return {
    totalCalories: wholeNumber(node.totalCalories, MAX_RECIPE_CALORIES),
    servings: wholeNumber(node.servings, MAX_SERVINGS),
  };
}
