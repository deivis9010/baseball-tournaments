// A file of its own: nestjs-pino builds its pino-http instance once per module registry (a module
// singleton), so a recording stream only takes effect in the first app a test file creates.
import { Writable } from 'node:stream';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Connection } from 'mongoose';
import { PARAMS_PROVIDER_TOKEN, type Params } from 'nestjs-pino';
import type { Options } from 'pino-http';
import request from 'supertest';
import { buildLoggerParams } from '../../src/common/logging/logger-params';
import { createTestApp } from '../helpers/create-test-app';

interface LogLine {
  readonly req?: { readonly url?: unknown };
  readonly res?: { readonly statusCode?: unknown };
}

/** Request log lines (those with `res`) written by pino-http for `url`. */
function requestLogsOf(lines: readonly string[], url: string): LogLine[] {
  return lines
    .map((line): LogLine => {
      const parsed: unknown = JSON.parse(line);
      return typeof parsed === 'object' && parsed !== null ? parsed : {};
    })
    .filter((line) => line.res !== undefined && line.req?.url === url);
}

/** Lets pino-http write the log line of a response that supertest has already received. */
async function flushLogs(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe('Request logs of the health check (e2e)', () => {
  const lines: string[] = [];
  let app: NestExpressApplication;

  beforeAll(async () => {
    // The real logger params at level info, writing to memory instead of stdout.
    const { pinoHttp } = buildLoggerParams({ logLevel: 'info', nodeEnv: 'test' });
    if (pinoHttp === undefined || Array.isArray(pinoHttp) || !('level' in pinoHttp)) {
      throw new Error('expected pino-http options');
    }
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback): void {
        lines.push(chunk.toString());
        callback();
      },
    });
    const options: Options = pinoHttp;
    const params: Params = { pinoHttp: [options, stream] };
    app = await createTestApp({ providers: [{ provide: PARAMS_PROVIDER_TOKEN, useValue: params }] });
  });

  beforeEach(() => {
    lines.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  it('writes no request log line for a successful health check', async () => {
    await request(app.getHttpServer()).get('/api/health').expect(200);
    await request(app.getHttpServer()).get('/api/not-a-route').expect(404);
    await flushLogs();

    expect(requestLogsOf(lines, '/api/health')).toEqual([]);
    expect(requestLogsOf(lines, '/api/not-a-route')).toHaveLength(1);
  });

  it('writes a request log line for a failed health check', async () => {
    await app.get<Connection>(getConnectionToken()).close();

    await request(app.getHttpServer()).get('/api/health').expect(503);
    await flushLogs();

    expect(requestLogsOf(lines, '/api/health')).toMatchObject([{ res: { statusCode: 503 } }]);
  });
});
