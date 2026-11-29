import { Writable } from 'stream';
import express from 'express';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@sentry/node', () => ({ captureException: vi.fn() }));

import * as Sentry from '@sentry/node';
import { createLogger, errorMiddleware, logger, reportError } from '../src/logging/index.js';

/** A destination that collects the JSON lines Pino writes. */
function capture() {
  const lines: Record<string, unknown>[] = [];
  const destination = new Writable({
    write(chunk, _encoding, done) {
      lines.push(JSON.parse(chunk.toString()));
      done();
    },
  });
  return { lines, destination };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

afterEach(() => {
  vi.restoreAllMocks();
  vi.mocked(Sentry.captureException).mockClear();
  delete process.env.LOG_LEVEL;
});

describe('createLogger', () => {
  it('writes structured entries with the message and context', async () => {
    const { lines, destination } = capture();
    const log = createLogger({ level: 'debug', destination });

    log.debug('debugging', { step: 1 });
    log.info('hello', { url: 'https://example.com' });
    log.warn('careful');
    log.error('broken', { err: new Error('boom') });
    await flush();

    expect(lines.map((line) => [line.level, line.msg])).toEqual([
      [20, 'debugging'],
      [30, 'hello'],
      [40, 'careful'],
      [50, 'broken'],
    ]);
    expect(lines[0]).toMatchObject({ step: 1, service: 'my-recipe-book-backend' });
    expect(lines[1]).toMatchObject({ url: 'https://example.com' });
    expect(lines[3].err).toMatchObject({ type: 'Error', message: 'boom' });
    expect((lines[3].err as { stack: string }).stack).toContain('boom');
  });

  it('adds child bindings to every entry', async () => {
    const { lines, destination } = capture();
    createLogger({ level: 'info', destination }).child({ requestId: 'r1' }).child({ step: 'fetch' }).info('x');
    await flush();
    expect(lines[0]).toMatchObject({ requestId: 'r1', step: 'fetch', msg: 'x' });
  });

  it('takes the level from LOG_LEVEL and is silent under test otherwise', async () => {
    const { lines, destination } = capture();
    createLogger({ destination }).error('hidden');

    process.env.LOG_LEVEL = 'warn';
    const log = createLogger({ destination });
    log.info('filtered');
    log.warn('kept');
    await flush();

    expect(lines.map((line) => line.msg)).toEqual(['kept']);
  });
});

describe('reportError', () => {
  it('logs the error with its context and sends it to Sentry', () => {
    const error = vi.spyOn(logger, 'error');
    const failure = new Error('db down');

    reportError(failure, 'Failed to save recipe', { recipeId: 'r1' });

    expect(error).toHaveBeenCalledWith('Failed to save recipe', { recipeId: 'r1', err: failure });
    expect(Sentry.captureException).toHaveBeenCalledWith(failure, {
      extra: { message: 'Failed to save recipe', recipeId: 'r1' },
    });
  });
});

describe('errorMiddleware', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  let error: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    warn = vi.spyOn(logger, 'warn');
    error = vi.spyOn(logger, 'error');
  });

  function app() {
    const server = express();
    server.use(express.json({ limit: '10b' }));
    server.post('/echo', (req, res) => res.json(req.body));
    server.get('/boom', () => {
      throw new Error('kaboom');
    });
    server.get('/teapot', () => {
      throw Object.assign(new Error('no coffee'), { statusCode: 418 });
    });
    server.use(errorMiddleware);
    return request(server);
  }

  it('answers malformed JSON with a 400 and a warning, without reporting it', async () => {
    const res = await app().post('/echo').set('content-type', 'application/json').send('{bad');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ success: false, error: 'Invalid request body' });
    expect(warn).toHaveBeenCalledWith(
      'request.rejected',
      expect.objectContaining({ method: 'POST', path: '/echo', status: 400, type: 'entity.parse.failed' })
    );
    expect(Sentry.captureException).not.toHaveBeenCalled();
  });

  it('keeps other client statuses', async () => {
    const big = await app().post('/echo').send({ text: 'far too long' });
    expect(big.status).toBe(413);
    expect(big.body.error).toBe('Request body too large');

    const teapot = await app().get('/teapot');
    expect(teapot.status).toBe(418);
    expect(teapot.body.error).toBe('Bad request');
  });

  it('reports unexpected errors and hides them behind a 500', async () => {
    const res = await app().get('/boom');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ success: false, error: 'Internal server error' });
    expect(error).toHaveBeenCalledWith(
      'request.failed',
      expect.objectContaining({ method: 'GET', path: '/boom', err: expect.any(Error) })
    );
    expect(Sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it('leaves responses that already started to Express', () => {
    const next = vi.fn();
    const failure = new Error('after headers');
    const res = { headersSent: true, status: vi.fn() };

    errorMiddleware(failure, { method: 'GET', path: '/late' } as never, res as never, next);

    expect(next).toHaveBeenCalledWith(failure);
    expect(res.status).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
  });
});
