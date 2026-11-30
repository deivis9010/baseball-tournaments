import type { NestApplicationOptions } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { PinoLogger } from 'nestjs-pino';
import request from 'supertest';
import { configureApp } from '../../src/core/bootstrap/configure-app';
import { createTestApp } from '../helpers/create-test-app';
import { FakeEchoController } from '../helpers/fake-echo.controller';

const ALLOWED_ORIGIN = 'http://localhost:5173';
const DISALLOWED_ORIGIN = 'http://fake-evil.example';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

describe('HTTP security (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ controllers: [FakeEchoController] });
  });

  afterAll(async () => {
    await app.close();
  });

  it('sends the helmet headers and hides x-powered-by', async () => {
    const response = await request(app.getHttpServer()).post('/api/fake-echo').send({ name: 'fake' });

    expect(response.headers['x-content-type-options']).toBe('nosniff');
    expect(response.headers['content-security-policy']).toContain("default-src 'self'");
    expect(response.headers).not.toHaveProperty('x-powered-by');
  });

  it('allows an origin of the allow-list with credentials', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/fake-echo')
      .set('Origin', ALLOWED_ORIGIN)
      .send({ name: 'fake' });

    expect(response.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
    expect(response.headers['access-control-allow-credentials']).toBe('true');
  });

  it('does not allow an origin outside the allow-list', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/fake-echo')
      .set('Origin', DISALLOWED_ORIGIN)
      .send({ name: 'fake' });

    expect(response.headers).not.toHaveProperty('access-control-allow-origin');
  });

  it('answers a preflight from an allowed origin', async () => {
    const response = await request(app.getHttpServer())
      .options('/api/fake-echo')
      .set('Origin', ALLOWED_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

    expect(response.status).toBe(204);
    expect(response.headers['access-control-allow-origin']).toBe(ALLOWED_ORIGIN);
    expect(response.headers['access-control-allow-methods']).toContain('POST');
  });

  it('does not allow a preflight from an origin outside the allow-list', async () => {
    const response = await request(app.getHttpServer())
      .options('/api/fake-echo')
      .set('Origin', DISALLOWED_ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set('Access-Control-Request-Headers', 'content-type');

    expect(response.headers).not.toHaveProperty('access-control-allow-origin');
  });

  it('marks responses as varying by Origin so caches do not share them across origins', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/fake-echo')
      .set('Origin', ALLOWED_ORIGIN)
      .send({ name: 'fake' });

    expect(response.headers.vary).toContain('Origin');
  });

  it('serves the routes under /api only', async () => {
    const prefixed = await request(app.getHttpServer()).post('/api/fake-echo').send({ name: 'fake' });
    const unprefixed = await request(app.getHttpServer()).post('/fake-echo').send({ name: 'fake' });

    expect(prefixed.status).toBe(200);
    expect(unprefixed.status).toBe(404);
    expect(unprefixed.body).toEqual({ code: 'ROUTE_NOT_FOUND' });
  });

  it('does not serve the OpenAPI docs outside development', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs');

    expect(response.status).toBe(404);
  });

  it('answers 400 REQUEST_MALFORMED for malformed JSON', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/fake-echo')
      .set('Content-Type', 'application/json')
      .send('{"name": fake-unquoted');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ code: 'REQUEST_MALFORMED' });
  });

  it('accepts a JSON body just under 100kb', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/fake-echo')
      .send({ name: 'x'.repeat(99_000) });

    expect(response.status).toBe(200);
  });

  it('answers 413 PAYLOAD_TOO_LARGE for a JSON body over 100kb', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/fake-echo')
      .send({ name: 'x'.repeat(103_000) });

    expect(response.status).toBe(413);
    expect(response.body).toEqual({ code: 'PAYLOAD_TOO_LARGE' });
  });
});

describe('Rate limit (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({
      controllers: [FakeEchoController],
      config: { rateLimit: { ttlMs: 60_000, limit: 2 } },
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 429 RATE_LIMIT_EXCEEDED with a request id after the limit', async () => {
    await request(app.getHttpServer()).post('/api/fake-echo').send({ name: 'fake' });
    await request(app.getHttpServer()).post('/api/fake-echo').send({ name: 'fake' });

    const response = await request(app.getHttpServer()).post('/api/fake-echo').send({ name: 'fake' });

    expect(response.status).toBe(429);
    expect(response.body).toEqual({ code: 'RATE_LIMIT_EXCEEDED' });
    expect(response.headers['x-request-id']).toMatch(UUID_PATTERN);
  });

  it('tells the client when to retry after the limit', async () => {
    const response = await request(app.getHttpServer()).post('/api/fake-echo').send({ name: 'fake' });

    expect(response.status).toBe(429);
    expect(Number(response.headers['retry-after'])).toBeGreaterThan(0);
  });
});

interface LoggedLine {
  readonly obj: unknown;
  readonly msg: string | undefined;
}

describe('Log of errors raised before the request logger (e2e)', () => {
  const warnings: LoggedLine[] = [];
  const ignore = (): void => undefined;
  // Replaces PinoLogger for the whole app; only `warn` is recorded.
  const recordingLogger = {
    setContext: ignore,
    trace: ignore,
    debug: ignore,
    info: ignore,
    error: ignore,
    fatal: ignore,
    assign: ignore,
    warn(obj: unknown, msg?: string): void {
      warnings.push({ obj, msg });
    },
  };
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({
      controllers: [FakeEchoController],
      providers: [{ provide: PinoLogger, useValue: recordingLogger }],
    });
  });

  afterAll(async () => {
    await app.close();
  });

  it('logs a malformed JSON body at warn with only method, path, request id and code', async () => {
    await request(app.getHttpServer())
      .post('/api/fake-echo?token=fake-token')
      .set('Content-Type', 'application/json')
      .set('x-request-id', 'fake-id-malformed')
      .send('{"password": fake-secret');

    expect(warnings).toEqual([
      {
        obj: { reqId: 'fake-id-malformed', method: 'POST', path: '/api/fake-echo', code: 'REQUEST_MALFORMED' },
        msg: 'Request rejected before the request logger',
      },
    ]);
  });
});

describe('OpenAPI docs in development (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    // A minimal app (no AppModule): only `configureApp` decides whether the docs exist. AppModule
    // is avoided because `development` would also switch its logger to pino-pretty.
    const moduleRef = await Test.createTestingModule({ controllers: [FakeEchoController] }).compile();
    const appOptions: Pick<NestApplicationOptions, 'bodyParser' | 'logger'> = { bodyParser: false, logger: false };
    app = moduleRef.createNestApplication<NestExpressApplication>(appOptions);
    configureApp(app, { corsOrigins: [ALLOWED_ORIGIN], nodeEnv: 'development', trustProxy: false });
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves Swagger UI at /api/docs with the default CSP', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs');

    expect(response.status).toBe(200);
    expect(response.text).toContain('swagger-ui');
    expect(response.headers['content-security-policy']).toContain("script-src 'self'");
  });

  it('loads every Swagger UI script from a file, so the default CSP does not block it', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs');

    expect(response.text).toContain('<script src=');
    expect(response.text).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    expect(response.text).not.toMatch(/\son[a-z]+="/);
  });
});
