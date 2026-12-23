import { Writable } from 'node:stream';
import { describe, expect, it } from '@jest/globals';
import { mongo } from 'mongoose';
import { pino, type LoggerOptions } from 'pino';
import type { Options } from 'pino-http';
import {
  buildLoggerParams,
  levelForResponse,
  MASKED_PATH_SEGMENT,
  routeProps,
  routeTemplateOf,
  safePathOf,
  serializeRequest,
} from '../../../../src/common/logging/logger-params';
import { LOG_CENSOR, LOG_REDACT_PATHS } from '../../../../src/common/logging/log-redaction';

const fakeRequest = {};

/** The pino-http options of the params (always an object in our config). */
function pinoHttpOptionsOf(nodeEnv: 'development' | 'test' | 'production'): Options {
  const { pinoHttp } = buildLoggerParams({ logLevel: 'info', nodeEnv });
  if (pinoHttp === undefined || Array.isArray(pinoHttp) || !('level' in pinoHttp)) {
    throw new Error('expected pino-http options');
  }
  return pinoHttp;
}

/** A pino logger with the redaction of the app that writes its lines to memory. */
function buildMemoryLogger(redact: LoggerOptions['redact']): { logger: pino.Logger; lines: string[] } {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _encoding, callback): void {
      lines.push(chunk.toString());
      callback();
    },
  });
  return { logger: pino({ level: 'info', redact }, stream), lines };
}

describe('buildLoggerParams', () => {
  it('uses the configured log level', () => {
    const { pinoHttp } = buildLoggerParams({ logLevel: 'warn', nodeEnv: 'production' });

    expect(pinoHttp).toMatchObject({ level: 'warn' });
  });

  it('uses pino-pretty only in development', () => {
    const options = pinoHttpOptionsOf('development');

    expect(options.transport).toMatchObject({ target: 'pino-pretty' });
  });

  it.each(['test', 'production'] as const)('writes plain JSON without transport in %s', (nodeEnv) => {
    const options = pinoHttpOptionsOf(nodeEnv);

    expect(options.transport).toBeUndefined();
  });

  it('redacts the authorization and cookie headers, set-cookie, passwords and tokens', async () => {
    const { logger, lines } = buildMemoryLogger(pinoHttpOptionsOf('production').redact);

    logger.info({
      req: { headers: { authorization: 'Bearer fake-token', cookie: 'sid=fake', accept: 'application/json' } },
      res: { headers: { 'set-cookie': 'sid=fake' } },
      body: { password: 'fake-password', token: 'fake-token' },
    });
    await new Promise((resolve) => setImmediate(resolve));

    const logged: unknown = JSON.parse(lines.join(''));
    expect(logged).toMatchObject({
      req: { headers: { authorization: LOG_CENSOR, cookie: LOG_CENSOR, accept: 'application/json' } },
      res: { headers: { 'set-cookie': LOG_CENSOR } },
      body: { password: LOG_CENSOR, token: LOG_CENSOR },
    });
    expect(lines.join('')).not.toContain('fake-token');
  });

  it.each(['currentPassword', 'newPassword', 'passwordHash', 'tokenHash', 'accessToken', 'refreshToken'])(
    'redacts %s one level deep',
    async (field) => {
      const { logger, lines } = buildMemoryLogger(pinoHttpOptionsOf('production').redact);

      logger.info({ body: { [field]: 'fake-secret-value', email: 'fake@example.test' } });
      await new Promise((resolve) => setImmediate(resolve));

      const logged: unknown = JSON.parse(lines.join(''));
      expect(logged).toMatchObject({ body: { [field]: LOG_CENSOR, email: 'fake@example.test' } });
      expect(lines.join('')).not.toContain('fake-secret-value');
    },
  );

  it('redacts a refresh token cookie in the request and response headers', async () => {
    const { logger, lines } = buildMemoryLogger(pinoHttpOptionsOf('production').redact);

    logger.info({
      req: { headers: { cookie: '__Secure-refresh_token=fake-refresh-value' } },
      res: { headers: { 'set-cookie': ['__Secure-refresh_token=fake-refresh-value; Path=/api/auth; HttpOnly'] } },
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(lines.join('')).not.toContain('fake-refresh-value');
  });

  it('redacts the secret and the client IP headers of the edge proxy', async () => {
    const { logger, lines } = buildMemoryLogger(pinoHttpOptionsOf('production').redact);

    logger.info({
      req: {
        headers: {
          'x-edge-proxy-secret': 'fake-edge-proxy-secret-value',
          'x-edge-client-ip': '203.0.113.77',
          accept: 'application/json',
        },
      },
    });
    await new Promise((resolve) => setImmediate(resolve));

    const logged: unknown = JSON.parse(lines.join(''));
    expect(logged).toMatchObject({
      req: {
        headers: { 'x-edge-proxy-secret': LOG_CENSOR, 'x-edge-client-ip': LOG_CENSOR, accept: 'application/json' },
      },
    });
    expect(lines.join('')).not.toMatch(/fake-edge-proxy-secret-value|203\.0\.113\.77/);
  });

  it('redacts the CURP of a request body and of a nested new player', async () => {
    const { logger, lines } = buildMemoryLogger(pinoHttpOptionsOf('production').redact);

    logger.info({
      body: { curp: 'FAKE000101HYNXXX01', newPlayer: { curp: 'FAKE000202MYNXXX02', firstName: 'Fake' } },
    });
    await new Promise((resolve) => setImmediate(resolve));

    const logged: unknown = JSON.parse(lines.join(''));
    expect(logged).toMatchObject({ body: { curp: LOG_CENSOR, newPlayer: { curp: LOG_CENSOR, firstName: 'Fake' } } });
    expect(lines.join('')).not.toMatch(/FAKE000[12]0[12]/);
  });

  it.each(['curp', 'curpEncrypted', 'curpHash'])('redacts %s one level deep', async (field) => {
    const { logger, lines } = buildMemoryLogger(pinoHttpOptionsOf('production').redact);

    logger.info({ player: { [field]: 'FAKE000303HYNXXX03', team: 'fake-team' } });
    await new Promise((resolve) => setImmediate(resolve));

    const logged: unknown = JSON.parse(lines.join(''));
    expect(logged).toMatchObject({ player: { [field]: LOG_CENSOR, team: 'fake-team' } });
    expect(lines.join('')).not.toContain('FAKE000303HYNXXX03');
  });

  it('redacts the field encryption variables at the top level and one level deep', async () => {
    const { logger, lines } = buildMemoryLogger(pinoHttpOptionsOf('production').redact);

    logger.info({
      FIELD_ENCRYPTION_KEYS: 'fake-keyring-value',
      FIELD_FINGERPRINT_KEY: 'fake-fingerprint-value',
      env: { FIELD_ENCRYPTION_KEYS: 'fake-keyring-value', FIELD_FINGERPRINT_KEY: 'fake-fingerprint-value' },
    });
    await new Promise((resolve) => setImmediate(resolve));

    expect(lines.join('')).not.toMatch(/fake-keyring-value|fake-fingerprint-value/);
  });

  it('keeps the value of a MongoDB driver error out of a logged error', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback): void {
        lines.push(chunk.toString());
        callback();
      },
    });
    const logger = pino({ level: 'info', serializers: pinoHttpOptionsOf('production').serializers }, stream);
    const driverError = Object.assign(
      new mongo.MongoServerError({ code: 11000, errmsg: 'E11000 dup key: { email: "fake-person@example.test" }' }),
      { keyPattern: { email: 1 }, keyValue: { email: 'fake-person@example.test' } },
    );

    logger.error({ err: new Error('wrapper', { cause: driverError }) }, 'Unexpected error');
    await new Promise((resolve) => setImmediate(resolve));

    expect(lines.join('')).not.toContain('fake-person');
    expect(lines.join('')).toContain('"keyFields":["email"]');
  });

  it('configures every exported redact path', () => {
    const options = pinoHttpOptionsOf('production');

    expect(options.redact).toEqual({ paths: [...LOG_REDACT_PATHS], censor: LOG_CENSOR });
  });
});

describe('serializeRequest', () => {
  it('keeps id, method, path, headers and remote address and drops the query string', () => {
    const serialized = serializeRequest({
      id: 'fake-id',
      method: 'GET',
      url: '/fake?token=fake-token',
      headers: { accept: 'application/json' },
      remoteAddress: '127.0.0.1',
      query: { token: 'fake-token' },
      params: {},
      remotePort: 1234,
    } as Parameters<typeof serializeRequest>[0]);

    expect(serialized).toEqual({
      id: 'fake-id',
      method: 'GET',
      url: '/fake',
      headers: { accept: 'application/json' },
      remoteAddress: '127.0.0.1',
    });
  });

  it('drops the raw incoming x-request-id header and keeps the other headers', () => {
    const serialized = serializeRequest({
      id: 'fake-final-id',
      headers: { 'x-request-id': 'fake-raw-id', accept: 'application/json' },
    });

    expect(serialized.headers).toEqual({ accept: 'application/json' });
    expect(serialized.id).toBe('fake-final-id');
  });

  it('keeps a url without query string as it is', () => {
    const serialized = serializeRequest({ url: '/fake' });

    expect(serialized.url).toBe('/fake');
  });

  it('masks a segment that is not an ObjectId or a route literal', () => {
    const serialized = serializeRequest({ url: '/api/players/FAKE900615HYNXXX09/identity?curp=FAKE900615HYNXXX09' });

    expect(serialized.url).toBe(`/api/players/${MASKED_PATH_SEGMENT}/identity`);
  });

  it('leaves a url that is not a text as it is', () => {
    const serialized = serializeRequest({ url: 42 });

    expect(serialized.url).toBe(42);
  });

  it('works with what pino-http hands it, also when the Express route is still unknown', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback): void {
        lines.push(chunk.toString());
        callback();
      },
    });
    const logger = pino({ level: 'info', serializers: pinoHttpOptionsOf('production').serializers }, stream);

    logger.child({ req: { method: 'GET', url: '/api/fake/fake900615hynxxx09', headers: {}, socket: {} } }).info('x');
    await new Promise((resolve) => setImmediate(resolve));

    expect(lines.join('')).toContain(`"url":"/api/fake/${MASKED_PATH_SEGMENT}"`);
    expect(lines.join('')).not.toContain('900615');
  });
});

describe('safePathOf', () => {
  it.each([
    ['/api/organizations/665f1c2e8a1b2c3d4e5f6a70/players', '/api/organizations/665f1c2e8a1b2c3d4e5f6a70/players'],
    ['/api/organizations/665f1c2e8a1b2c3d4e5f6a70/players/search-by-curp', 'same'],
    ['/api/health/', 'same'],
    ['/api/not-a-route', 'same'],
    ['/', 'same'],
  ])('keeps %s', (path, expected) => {
    expect(safePathOf(path)).toBe(expected === 'same' ? path : expected);
  });

  it.each([
    ['an uppercase CURP', '/api/FAKE900615HYNXXX09'],
    ['a lowercase CURP', '/api/fake900615hynxxx09'],
    ['an email', '/api/fake.person@example.test'],
    ['a phone', '/api/9990000000'],
    ['an encoded text', '/api/fake%20value'],
    ['an uppercase ObjectId', '/api/665F1C2E8A1B2C3D4E5F6A70'],
    ['an underscore', '/api/fake_value'],
    ['a dot segment', '/api/..'],
  ])('masks %s', (_label, path) => {
    expect(safePathOf(path)).toBe(`/api/${MASKED_PATH_SEGMENT}`);
  });

  it('drops the query string and masks every unsafe segment', () => {
    expect(safePathOf('/api/A1/players/B2/identity?q=fake')).toBe(
      `/api/${MASKED_PATH_SEGMENT}/players/${MASKED_PATH_SEGMENT}/identity`,
    );
  });
});

describe('routeTemplateOf and routeProps', () => {
  it('reads the template of the route Express matched, with the base url', () => {
    const req = { baseUrl: '', route: { path: '/api/organizations/:organizationId/players/:id' } };

    expect(routeTemplateOf(req)).toBe('/api/organizations/:organizationId/players/:id');
    expect(routeProps(req)).toEqual({ route: '/api/organizations/:organizationId/players/:id' });
  });

  it.each([
    ['no route', {}],
    ['the wildcard route of the logger middleware', { route: { path: '/api{/*splat}' } }],
    ['a route path that is not a text', { route: { path: /fake/ } }],
    ['a route that is not an object', { route: 'fake' }],
    ['no request', undefined],
  ])('adds nothing for %s', (_label, req) => {
    expect(routeTemplateOf(req)).toBeUndefined();
    expect(routeProps(req)).toEqual({});
  });

  it('is the customProps of pino-http', () => {
    expect(pinoHttpOptionsOf('production').customProps).toBe(routeProps);
  });
});

describe('levelForResponse', () => {
  it.each([
    [200, 'info'],
    [404, 'warn'],
    [500, 'error'],
  ] as const)('logs a %i response at %s', (statusCode, level) => {
    expect(levelForResponse(fakeRequest, { statusCode })).toBe(level);
  });

  it('logs a failed response at error', () => {
    expect(levelForResponse(fakeRequest, { statusCode: 200 }, new Error('fake'))).toBe('error');
  });

  it.each(['/api/health', '/api/health/', '/api/health?probe=fake'])('does not log a successful GET %s', (url) => {
    expect(levelForResponse({ method: 'GET', originalUrl: url }, { statusCode: 200 })).toBe('silent');
  });

  it('does not log a successful HEAD /api/health', () => {
    expect(levelForResponse({ method: 'HEAD', originalUrl: '/api/health' }, { statusCode: 200 })).toBe('silent');
  });

  it('logs a failed HEAD /api/health at error', () => {
    expect(levelForResponse({ method: 'HEAD', originalUrl: '/api/health' }, { statusCode: 503 })).toBe('error');
  });

  it('reads the path from url when originalUrl is missing', () => {
    expect(levelForResponse({ method: 'GET', url: '/api/health' }, { statusCode: 200 })).toBe('silent');
  });

  it('logs a failed health check at error', () => {
    expect(levelForResponse({ method: 'GET', originalUrl: '/api/health' }, { statusCode: 503 })).toBe('error');
  });

  it('logs a rate-limited health check at warn', () => {
    expect(levelForResponse({ method: 'GET', originalUrl: '/api/health' }, { statusCode: 429 })).toBe('warn');
  });

  it.each([
    ['POST', '/api/health'],
    ['GET', '/api/healthz'],
    ['GET', '/api/health/fake'],
    ['GET', '/health'],
  ])('logs a successful %s %s at info', (method, url) => {
    expect(levelForResponse({ method, originalUrl: url }, { statusCode: 200 })).toBe('info');
  });
});
