// Must stay the first import: AppModule decides whether to import ExampleModule when it is loaded.
import '../helpers/set-production-env';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { AppConfigService } from '../../src/core/config/app-config.service';
import { createTestApp } from '../helpers/create-test-app';

describe('Example module in production (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('runs with the validated NODE_ENV set to production', () => {
    expect(app.get(AppConfigService).nodeEnv).toBe('production');
  });

  it('does not register the example routes', async () => {
    const response = await request(app.getHttpServer()).get('/api/organizations/665f1c2e8a1b2c3d4e5f6a70/examples');

    const body: unknown = response.body;
    expect(response.status).toBe(404);
    expect(body).toStrictEqual({ code: 'ROUTE_NOT_FOUND' });
  });

  it('still serves the rest of the API', async () => {
    const response = await request(app.getHttpServer()).get('/api/health');

    expect(response.status).toBe(200);
  });
});
