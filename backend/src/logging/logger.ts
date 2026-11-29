import { createRequire } from 'module';
import pino, { type DestinationStream, type Logger as PinoLogger } from 'pino';

/**
 * The application's logging contract. This file is the only place that knows the
 * provider (Pino) - swapping to another logger means reimplementing `createLogger`.
 */
export type LogContext = Record<string, unknown>;

export interface Logger {
  debug(message: string, context?: LogContext): void;
  info(message: string, context?: LogContext): void;
  warn(message: string, context?: LogContext): void;
  error(message: string, context?: LogContext): void;
  /** A logger that adds `bindings` to every entry. */
  child(bindings: LogContext): Logger;
}

export type LoggerOptions = {
  level?: string;
  /** Where entries are written; defaults to stdout. */
  destination?: DestinationStream;
  pretty?: boolean;
};

function defaultLevel(): string {
  const configured = process.env.LOG_LEVEL?.trim();
  if (configured) return configured;
  return process.env.NODE_ENV === 'test' ? 'silent' : 'info';
}

/** Human-readable output for local development, if the dev dependency is installed. */
function prettyAvailable(): boolean {
  if (process.env.NODE_ENV === 'production' || process.env.NODE_ENV === 'test') return false;
  try {
    createRequire(import.meta.url).resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

function wrap(instance: PinoLogger): Logger {
  return {
    debug: (message, context) => instance.debug(context ?? {}, message),
    info: (message, context) => instance.info(context ?? {}, message),
    warn: (message, context) => instance.warn(context ?? {}, message),
    error: (message, context) => instance.error(context ?? {}, message),
    child: (bindings) => wrap(instance.child(bindings)),
  };
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const level = options.level ?? defaultLevel();
  const base = { level, base: { service: 'my-recipe-book-backend' } };

  if (options.destination) return wrap(pino(base, options.destination));
  if (options.pretty ?? prettyAvailable()) {
    return wrap(pino({ ...base, transport: { target: 'pino-pretty', options: { colorize: true } } }));
  }
  return wrap(pino(base));
}

/** Shared application logger. Call its methods (not destructured copies) so tests can spy on them. */
export const logger: Logger = createLogger();
