import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { getConnectionToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Connection } from 'mongoose';
import request from 'supertest';
import { createTestApp } from '../helpers/create-test-app';

describe('Health check (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    // A global limit of 2 shows that the health check does not use it.
    app = await createTestApp({ config: { rateLimit: { ttlMs: 60_000, limit: 2 } } });
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 200 with only the status and the mongo check', async () => {
    const response = await request(app.getHttpServer()).get('/api/health');

    expect(response.status).toBe(200);
    expect(response.body).toStrictEqual({ status: 'ok', checks: { mongo: 'up' } });
  });

  it('tells caches not to store the answer', async () => {
    const response = await request(app.getHttpServer()).get('/api/health');

    expect(response.headers['cache-control']).toBe('no-store');
  });

  it('is not limited by the global rate limit', async () => {
    const statuses: number[] = [];

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(app.getHttpServer()).get('/api/health');
      statuses.push(response.status);
    }

    expect(statuses).toEqual([200, 200, 200, 200, 200]);
  });
});

describe('Health check with MongoDB down (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
    await app.get<Connection>(getConnectionToken()).close();
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 503 SERVICE_UNAVAILABLE quickly, without internal details', async () => {
    const startedAt = Date.now();

    const response = await request(app.getHttpServer()).get('/api/health');

    expect(response.status).toBe(503);
    expect(response.body).toStrictEqual({ code: 'SERVICE_UNAVAILABLE', details: { checks: { mongo: 'down' } } });
    expect(Date.now() - startedAt).toBeLessThan(1_000);
  });
});
