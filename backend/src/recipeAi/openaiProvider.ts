import OpenAI, { APIConnectionError, APIConnectionTimeoutError, APIError } from 'openai';
import { AiProviderError } from './errors.js';
import { RECIPE_SYSTEM_PROMPT, recipeUserPrompt } from './prompts.js';
import type { RecipeAiProvider, RecipeAiRequest, RecipeAiResult } from './provider.js';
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
  };
}
