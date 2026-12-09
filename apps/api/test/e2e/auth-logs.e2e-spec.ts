// A file of its own: nestjs-pino builds its pino-http instance once per module registry (a module
// singleton), so a recording stream only takes effect in the first app a test file creates.
import { Writable } from 'node:stream';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PARAMS_PROVIDER_TOKEN, type Params } from 'nestjs-pino';
import type { Options } from 'pino-http';
import request from 'supertest';
import { buildLoggerParams } from '../../src/common/logging/logger-params';
import {
  cookieHeader,
  createUserWithPassword,
  CSRF_HEADERS,
  FAKE_PASSWORD,
  refreshTokenOf,
} from '../helpers/auth-session';
import { createTestApp } from '../helpers/create-test-app';

/** Lets pino-http write the log line of a response that supertest has already received. */
async function flushLogs(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe('Logs of the auth endpoints (e2e)', () => {
  const lines: string[] = [];
  let app: NestExpressApplication;

  beforeAll(async () => {
    // The real logger params at the most verbose level, writing to memory instead of stdout.
    const { pinoHttp } = buildLoggerParams({ logLevel: 'trace', nodeEnv: 'test' });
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

  afterAll(async () => {
    await app.close();
  });

  it('never writes the typed email, the password, the access token or the refresh tokens', async () => {
    const user = await createUserWithPassword(app);
    const server = app.getHttpServer();

    await request(server).post('/api/auth/login').send({ email: user.email, password: 'fake-wrong-password-x' });
    await request(server)
      .post('/api/auth/login')
      .send({ email: 'fake-invalid-email', password: 'fake-rejected-password-y', extra: true });
    const login = await request(server).post('/api/auth/login').send({ email: user.email, password: FAKE_PASSWORD });
    const firstRefresh = refreshTokenOf(login);
    const refresh = await request(server)
      .post('/api/auth/refresh')
      .set(CSRF_HEADERS)
      .set('Cookie', cookieHeader(firstRefresh));
    const secondRefresh = refreshTokenOf(refresh);
    await request(server)
      .post('/api/auth/logout')
      .set(CSRF_HEADERS)
      .set('Authorization', `Bearer ${String((login.body as { accessToken: unknown }).accessToken)}`)
      .set('Cookie', cookieHeader(secondRefresh));
    await flushLogs();

    const output = lines.join('\n');
    const accessTokens = [login.body, refresh.body].map((body) =>
      String((body as { accessToken: unknown }).accessToken),
    );
    expect(lines.length).toBeGreaterThan(0);
    const secrets = [
      FAKE_PASSWORD,
      'fake-wrong-password-x',
      'fake-rejected-password-y',
      user.email,
      'fake-invalid-email',
      firstRefresh,
      secondRefresh,
      ...accessTokens,
    ];
    for (const secret of secrets) {
      expect(output).not.toContain(secret);
    }
  });
});
