import OpenAI, { APIConnectionError, APIConnectionTimeoutError, APIError } from 'openai';
import { AiProviderError } from './errors.js';
import {
  CALORIE_SYSTEM_PROMPT,
  DISH_SEARCH_PROMPT,
  RECIPE_SYSTEM_PROMPT,
  calorieUserPrompt,
  dishSearchPrompt,
  recipeUserPrompt,
} from './prompts.js';
import type {
  CalorieEstimateRequest,
  CalorieEstimateResult,
  DishSearchRequest,
  DishSearchResult,
  RecipeAiProvider,
  RecipeAiRequest,
  RecipeAiResult,
} from './provider.js';
import { AI_CALORIE_JSON_SCHEMA, parseAiCalorieEstimate } from './calorieSchema.js';
import { AI_RECIPE_JSON_SCHEMA, parseAiRecipe } from './recipeSchema.js';

export type OpenAiProviderOptions = {
  apiKey: string;
  model: string;
  timeoutMs: number;
  /** Lets tests substitute the HTTP client. */
  client?: Pick<OpenAI, 'responses'>;
};

/** A recipe never needs more than this; it also caps the cost of a runaway answer. */
const MAX_OUTPUT_TOKENS = 4000;
/** A dish search only answers with a short list of cited pages. */
const MAX_SEARCH_OUTPUT_TOKENS = 2000;
/** A calorie estimate is two numbers; the rest is room for low-effort reasoning. */
const MAX_CALORIE_OUTPUT_TOKENS = 2000;
const MAX_DISH_PAGES = 8;

/** Search results carry tracking parameters such as `utm_source=openai`; they are dropped. */
function cleanPageUrl(raw: string): string | null {
  try {
    const url = new URL(raw);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    for (const key of [...url.searchParams.keys()]) {
      if (key.toLowerCase().startsWith('utm_')) url.searchParams.delete(key);
    }
    url.hash = '';
    return url.toString();
  } catch {
    return null;
  }
}

/**
 * Pages cited in the answer come first (the model picked them as the best matches), then
 * the remaining sources of its searches. Text the model wrote is never read as a URL.
 */
function collectDishPages(response: OpenAI.Responses.Response): DishSearchResult['pages'] {
  const cited: DishSearchResult['pages'] = [];
  const searched: DishSearchResult['pages'] = [];

  for (const item of response.output ?? []) {
    if (item.type === 'message') {
      for (const part of item.content) {
        if (part.type !== 'output_text') continue;
        for (const annotation of part.annotations ?? []) {
          if (annotation.type === 'url_citation') {
            cited.push({ url: annotation.url, title: annotation.title || undefined });
          }
        }
      }
    } else if (item.type === 'web_search_call' && item.action?.type === 'search') {
      for (const source of item.action.sources ?? []) searched.push({ url: source.url });
    }
  }

  const pages: DishSearchResult['pages'] = [];
  const seen = new Set<string>();
  for (const page of [...cited, ...searched]) {
    const url = cleanPageUrl(page.url);
    if (!url || seen.has(url)) continue;
    seen.add(url);
    pages.push({ ...page, url });
    if (pages.length >= MAX_DISH_PAGES) break;
  }
  return pages;
}

type ResponseInput = OpenAI.Responses.ResponseCreateParamsNonStreaming['input'];

function buildInput(request: RecipeAiRequest): ResponseInput {
  const content: OpenAI.Responses.ResponseInputContent[] = [
    { type: 'input_text', text: recipeUserPrompt(request) },
  ];
  if (request.source === 'photo') {
    for (const image of request.images) {
      content.push({
        type: 'input_image',
        detail: 'high',
        image_url: `data:${image.mimeType};base64,${image.data.toString('base64')}`,
      });
    }
  }
  return [{ role: 'user', content }];
}

function findRefusal(response: OpenAI.Responses.Response): string | undefined {
  for (const item of response.output ?? []) {
    if (item.type !== 'message') continue;
    for (const part of item.content) {
      if (part.type === 'refusal') return part.refusal;
    }
  }
  return undefined;
}

/** Maps SDK failures onto provider-neutral codes; anything else is a bug and is rethrown. */
function toProviderError(error: unknown): unknown {
  if (error instanceof APIConnectionTimeoutError) {
    return new AiProviderError('timeout', 'The AI provider did not answer in time');
  }
  if (error instanceof APIConnectionError) {
    return new AiProviderError('unavailable', 'Could not reach the AI provider', {
      cause: error.cause instanceof Error ? error.cause.message : undefined,
    });
  }
  if (error instanceof APIError) {
    const status = error.status ?? 0;
    const code =
      status === 401 || status === 403
        ? 'auth'
        : status === 429
          ? 'rate_limited'
          : status >= 500
            ? 'unavailable'
            : 'bad_request';
    return new AiProviderError(code, error.message, {
      status,
      requestId: error.requestID ?? undefined,
      type: error.type,
      apiCode: error.code ?? undefined,
    });
  }
  return error;
}

/** Recipe extraction with OpenAI structured outputs (Responses API). */
export function createOpenAiProvider(options: OpenAiProviderOptions): RecipeAiProvider {
  const client =
    options.client ??
    new OpenAI({ apiKey: options.apiKey, timeout: options.timeoutMs, maxRetries: 1 });

  return {
    name: `openai:${options.model}`,
    async extractRecipe(request: RecipeAiRequest): Promise<RecipeAiResult> {
      let response: OpenAI.Responses.Response;
      try {
        response = await client.responses.create({
          model: options.model,
          instructions: RECIPE_SYSTEM_PROMPT,
          input: buildInput(request),
          text: {
            format: {
              type: 'json_schema',
              name: 'recipe',
              strict: true,
              schema: AI_RECIPE_JSON_SCHEMA as unknown as Record<string, unknown>,
            },
          },
          reasoning: { effort: 'low' },
          max_output_tokens: MAX_OUTPUT_TOKENS,
          // Page content and photos are only needed for this one answer.
          store: false,
        });
      } catch (error) {
        throw toProviderError(error);
      }

      const refusal = findRefusal(response);
      if (refusal) {
        throw new AiProviderError('refused', 'The model refused to answer', { refusal });
      }
      if (response.status === 'incomplete') {
        throw new AiProviderError('invalid_output', 'The model answer was cut off', {
          reason: response.incomplete_details?.reason,
        });
      }

      return {
        recipe: parseAiRecipe(response.output_text),
        model: response.model ?? options.model,
        usage: response.usage
          ? { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens }
          : undefined,
      };
    },

    async findDishPages(request: DishSearchRequest): Promise<DishSearchResult> {
      let response: OpenAI.Responses.Response;
      try {
        response = await client.responses.create({
          model: options.model,
          instructions: DISH_SEARCH_PROMPT,
          input: [{ role: 'user', content: [{ type: 'input_text', text: dishSearchPrompt(request) }] }],
          tools: [{ type: 'web_search', search_context_size: 'low' }],
          include: ['web_search_call.action.sources'],
          reasoning: { effort: 'low' },
          max_output_tokens: MAX_SEARCH_OUTPUT_TOKENS,
          store: false,
        });
      } catch (error) {
        throw toProviderError(error);
      }

      const refusal = findRefusal(response);
      if (refusal) {
        throw new AiProviderError('refused', 'The model refused to answer', { refusal });
      }

      return {
        // A cut-off answer still carries the searches made so far, so it is used as is.
        pages: collectDishPages(response),
        model: response.model ?? options.model,
        usage: response.usage
          ? { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens }
          : undefined,
      };
    },

    async estimateCalories(request: CalorieEstimateRequest): Promise<CalorieEstimateResult> {
      let response: OpenAI.Responses.Response;
      try {
        response = await client.responses.create({
          model: options.model,
          instructions: CALORIE_SYSTEM_PROMPT,
          input: [{ role: 'user', content: [{ type: 'input_text', text: calorieUserPrompt(request) }] }],
          text: {
            format: {
              type: 'json_schema',
              name: 'calorie_estimate',
              strict: true,
              schema: AI_CALORIE_JSON_SCHEMA as unknown as Record<string, unknown>,
            },
          },
          reasoning: { effort: 'low' },
          max_output_tokens: MAX_CALORIE_OUTPUT_TOKENS,
          store: false,
        });
      } catch (error) {
        throw toProviderError(error);
      }

      const refusal = findRefusal(response);
      if (refusal) {
        throw new AiProviderError('refused', 'The model refused to answer', { refusal });
      }
      if (response.status === 'incomplete') {
        throw new AiProviderError('invalid_output', 'The model answer was cut off', {
          reason: response.incomplete_details?.reason,
        });
      }

      return {
        estimate: parseAiCalorieEstimate(response.output_text),
        model: response.model ?? options.model,
        usage: response.usage
          ? { inputTokens: response.usage.input_tokens, outputTokens: response.usage.output_tokens }
          : undefined,
      };
    },
  };
}
