import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { createTestApp } from '../helpers/create-test-app';
import { FakeEchoController } from '../helpers/fake-echo.controller';

describe('App (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ controllers: [FakeEchoController] });
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 404 ROUTE_NOT_FOUND with only the code for an unknown route', async () => {
    const response = await request(app.getHttpServer()).get('/api/unknown-route');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ code: 'ROUTE_NOT_FOUND' });
  });

  it('answers 400 REQUEST_MALFORMED with only the code for a malformed JSON body', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/fake-echo')
      .set('Content-Type', 'application/json')
      .send('{"name": fake-unquoted');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ code: 'REQUEST_MALFORMED' });
  });

  it('answers 400 VALIDATION_FAILED with the invalid and unknown fields', async () => {
    const response = await request(app.getHttpServer()).post('/api/fake-echo').send({ name: 7, extra: 'fake' });

    expect(response.status).toBe(400);
    expect(response.body).toEqual({
      code: 'VALIDATION_FAILED',
      details: {
        fields: expect.arrayContaining([
          { field: 'name', constraints: ['isString'] },
          { field: 'extra', constraints: ['whitelistValidation'] },
        ]) as unknown,
      },
    });
  });

  it('accepts a valid body', async () => {
    const response = await request(app.getHttpServer()).post('/api/fake-echo').send({ name: 'fake name' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ name: 'fake name' });
  });

  it('answers 413 PAYLOAD_TOO_LARGE with only the code for a body over the size limit', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/fake-echo')
      .send({ name: 'x'.repeat(200_000) });

    expect(response.status).toBe(413);
    expect(response.body).toEqual({ code: 'PAYLOAD_TOO_LARGE' });
  });

  it('answers 500 INTERNAL_ERROR with only the code when a handler throws an unknown error', async () => {
    const response = await request(app.getHttpServer()).get('/api/fake-echo/fail');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ code: 'INTERNAL_ERROR' });
    expect(response.text).not.toContain('fake internal detail');
  });

  it('never echoes the rejected value in a validation error', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/fake-echo')
      .send({ name: { fake: '<script>fake</script>' } });

    expect(response.status).toBe(400);
    expect(response.text).not.toContain('<script>');
  });

  it('never reflects an unsafe unknown field name in a validation error', async () => {
    const response = await request(app.getHttpServer()).post('/api/fake-echo').send({ name: 'fake', '<script>k': 1 });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(response.text).not.toContain('<script>');
  });

  describe('x-request-id', () => {
    const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

    it('is generated on a 200 response', async () => {
      const response = await request(app.getHttpServer()).post('/api/fake-echo').send({ name: 'fake name' });

      expect(response.status).toBe(200);
      expect(response.headers['x-request-id']).toMatch(UUID_PATTERN);
    });

    it('is generated on a 404 response', async () => {
      const response = await request(app.getHttpServer()).get('/api/unknown-route');

      expect(response.status).toBe(404);
      expect(response.headers['x-request-id']).toMatch(UUID_PATTERN);
    });

    it('is present on a 500 response', async () => {
      const response = await request(app.getHttpServer()).get('/api/fake-echo/fail').set('x-request-id', 'fake-id-500');

      expect(response.status).toBe(500);
      expect(response.headers['x-request-id']).toBe('fake-id-500');
    });

    it('is present on an error raised before the logger middleware (malformed JSON)', async () => {
      const response = await request(app.getHttpServer())
        .post('/api/fake-echo')
        .set('Content-Type', 'application/json')
        .send('{"name": fake-unquoted');

      expect(response.status).toBe(400);
      expect(response.headers['x-request-id']).toMatch(UUID_PATTERN);
    });

    it('echoes a valid incoming id', async () => {
      const response = await request(app.getHttpServer()).get('/api/unknown-route').set('x-request-id', 'fake-Id-0123');

      expect(response.headers['x-request-id']).toBe('fake-Id-0123');
    });

    it.each([
      ['markup', '<script>'],
      ['65 characters', 'a'.repeat(65)],
      ['an encoded new line', 'abc%0Ainjected'],
    ])('replaces an incoming id with %s by a UUID', async (_case, value) => {
      const response = await request(app.getHttpServer()).get('/api/unknown-route').set('x-request-id', value);

      expect(response.headers['x-request-id']).toMatch(UUID_PATTERN);
    });
  });

  it('never echoes the malformed body in a REQUEST_MALFORMED error', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/fake-echo')
      .set('Content-Type', 'application/json')
      .send('{"<script>fake": unquoted');

    expect(response.status).toBe(400);
    expect(response.text).not.toContain('<script>');
  });
});
