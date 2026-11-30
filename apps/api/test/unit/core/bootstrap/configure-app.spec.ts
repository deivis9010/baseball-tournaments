import { NotFoundException } from '@nestjs/common';
import { describe, expect, it } from '@jest/globals';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureApp, rejectOutsidePrefix } from '../../../../src/core/bootstrap/configure-app';

interface RecordedCall {
  readonly method: string;
  readonly args: readonly unknown[];
}

type FakeAppMethods = Pick<
  NestExpressApplication,
  'set' | 'use' | 'enableCors' | 'useBodyParser' | 'setGlobalPrefix' | 'enableShutdownHooks'
>;

/**
 * Records the calls `configureApp` makes, in order. Only the methods it uses outside development
 * exist; Swagger needs a real app, so the development case is covered by the security e2e test.
 */
function buildRecordingApp(): { app: NestExpressApplication; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const record =
    (method: string) =>
    (...args: unknown[]): never => {
      calls.push({ method, args });
      return fake as never;
    };
  const fake: FakeAppMethods = {
    set: record('set'),
    use: record('use'),
    enableCors: record('enableCors'),
    useBodyParser: record('useBodyParser'),
    setGlobalPrefix: record('setGlobalPrefix'),
    enableShutdownHooks: record('enableShutdownHooks'),
  };
  // The fake has only the methods configureApp calls; the single cast is on purpose.
  return { app: fake as unknown as NestExpressApplication, calls };
}

const baseConfig: Parameters<typeof configureApp>[1] = {
  corsOrigins: ['http://localhost:5173'],
  nodeEnv: 'test',
  trustProxy: false,
};

describe('configureApp', () => {
  it('sets trust proxy, helmet, CORS, the JSON parser, the prefix and shutdown hooks in this order', () => {
    const { app, calls } = buildRecordingApp();

    configureApp(app, baseConfig);

    expect(calls.map(({ method }) => method)).toEqual([
      'set',
      'use',
      'enableCors',
      'use',
      'useBodyParser',
      'setGlobalPrefix',
      'enableShutdownHooks',
    ]);
  });

  it('allows exactly the configured origins with credentials', () => {
    const { app, calls } = buildRecordingApp();

    configureApp(app, baseConfig);

    expect(calls.find(({ method }) => method === 'enableCors')?.args).toEqual([
      { origin: ['http://localhost:5173'], credentials: true },
    ]);
  });

  it('parses only JSON bodies up to 100kb under the /api prefix', () => {
    const { app, calls } = buildRecordingApp();

    configureApp(app, baseConfig);

    expect(calls.find(({ method }) => method === 'useBodyParser')?.args).toEqual(['json', { limit: '100kb' }]);
    expect(calls.find(({ method }) => method === 'setGlobalPrefix')?.args).toEqual(['api']);
  });

  it.each([
    [false, false],
    [true, 1],
  ] as const)('with TRUST_PROXY=%s sets trust proxy to %s (one hop at most)', (trustProxy, expected) => {
    const { app, calls } = buildRecordingApp();

    configureApp(app, { ...baseConfig, trustProxy });

    expect(calls[0]).toEqual({ method: 'set', args: ['trust proxy', expected] });
  });

  it.each(['test', 'production'] as const)('does not set up the OpenAPI docs in %s', (nodeEnv) => {
    const { app, calls } = buildRecordingApp();

    configureApp(app, { ...baseConfig, nodeEnv });

    expect(calls).toHaveLength(7);
  });
});

describe('rejectOutsidePrefix', () => {
  function nextErrorFor(path: string): unknown {
    let received: unknown = 'not called';
    rejectOutsidePrefix({ path }, {}, (error?: unknown) => {
      received = error;
    });
    return received;
  }

  it.each(['/api', '/api/', '/api/fake-echo'])('lets %s through', (path) => {
    expect(nextErrorFor(path)).toBeUndefined();
  });

  it.each(['/', '/fake-echo', '/apiary', '/apix', '//api/fake-echo'])('rejects %s with a NotFoundException', (path) => {
    expect(nextErrorFor(path)).toBeInstanceOf(NotFoundException);
  });
});
