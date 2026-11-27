import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { getConnectionToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Connection } from 'mongoose';
import request from 'supertest';
import { createTestApp } from '../helpers/create-test-app';
import { FakeEchoController } from '../helpers/fake-echo.controller';

const VALID_ID = '65f1c2a4b3d4e5f60718293a';

describe('Database and input sanitization (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ controllers: [FakeEchoController] });
  });

  afterAll(async () => {
    await app.close();
  });

  it('boots connected to the test MongoDB replica set', () => {
    const connection = app.get<Connection>(getConnectionToken());

    expect(connection.readyState).toBe(1);
  });

  it('rejects an operator object in a body field', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/fake-echo')
      .send({ name: { $gt: '' } });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      code: 'VALIDATION_FAILED',
      details: { fields: [{ field: 'name', constraints: ['isString'] }] },
    });
  });

  it('rejects a $where key in the body without echoing it', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/fake-echo')
      .send({ name: 'fake', $where: 'this.name.length > 0' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      code: 'VALIDATION_FAILED',
      details: { fields: [{ field: '<invalid-field>', constraints: ['whitelistValidation'] }] },
    });
  });

  it('rejects an operator in a query parameter', async () => {
    const response = await request(app.getHttpServer()).get('/api/fake-echo/page?page[$gt]=0');

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
  });

  it('applies the pagination defaults through the global ValidationPipe', async () => {
    const response = await request(app.getHttpServer()).get('/api/fake-echo/page');

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ page: 1, limit: 20 });
  });

  it('converts pagination query strings to numbers', async () => {
    const response = await request(app.getHttpServer()).get('/api/fake-echo/page?page=2&limit=50');

    expect(response.body).toEqual({ page: 2, limit: 50 });
  });

  it('rejects a limit over the maximum', async () => {
    const response = await request(app.getHttpServer()).get('/api/fake-echo/page?limit=101');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      code: 'VALIDATION_FAILED',
      details: { fields: [{ field: 'limit', constraints: ['max'] }] },
    });
  });

  it('passes a valid ObjectId parameter to the handler', async () => {
    const response = await request(app.getHttpServer()).get(`/api/fake-echo/items/${VALID_ID}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ itemId: VALID_ID });
  });

  it('rejects an invalid ObjectId parameter with the parameter name', async () => {
    const response = await request(app.getHttpServer()).get('/api/fake-echo/items/fake-id');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      code: 'VALIDATION_FAILED',
      details: { fields: [{ field: 'itemId', constraints: ['isMongoId'] }] },
    });
  });
});
