/** Why a model call failed; logged so outages, quota and bad output can be told apart. */
export type AiProviderErrorCode =
  | 'not_configured'
  | 'auth'
  | 'rate_limited'
  | 'timeout'
  | 'unavailable'
  | 'refused'
  | 'invalid_output'
  | 'bad_request';

/** Raised by recipe AI providers; the import turns it into "AI unavailable", never a 500. */
export class AiProviderError extends Error {
  constructor(
    public readonly code: AiProviderErrorCode,
    message: string,
    /** Technical context for the logs (status, request id, ...). */
    public readonly details: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = 'AiProviderError';
  }
}
