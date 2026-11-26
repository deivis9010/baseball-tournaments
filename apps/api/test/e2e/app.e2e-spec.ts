import { Body, Controller, Get, HttpCode, type INestApplication, Post } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../../src/app.module';

class FakeEchoDto {
  @IsString()
  name!: string;
}

/** Test-only route with a JSON body, so the error handling of the real AppModule can be exercised. */
@Controller('fake-echo')
class FakeEchoController {
  @Post()
  @HttpCode(200)
  echo(@Body() body: FakeEchoDto): FakeEchoDto {
    return body;
  }

  @Get('fail')
  fail(): never {
    throw new Error('fake internal detail');
  }
}

describe('App (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [FakeEchoController],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 404 ROUTE_NOT_FOUND with only the code for an unknown route', async () => {
    const response = await request(app.getHttpServer()).get('/unknown-route');

    expect(response.status).toBe(404);
    expect(response.body).toEqual({ code: 'ROUTE_NOT_FOUND' });
  });

  it('answers 400 REQUEST_MALFORMED with only the code for a malformed JSON body', async () => {
    const response = await request(app.getHttpServer())
      .post('/fake-echo')
      .set('Content-Type', 'application/json')
      .send('{"name": fake-unquoted');

    expect(response.status).toBe(400);
    expect(response.body).toEqual({ code: 'REQUEST_MALFORMED' });
  });

  it('answers 400 VALIDATION_FAILED with the invalid and unknown fields', async () => {
    const response = await request(app.getHttpServer()).post('/fake-echo').send({ name: 7, extra: 'fake' });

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
    const response = await request(app.getHttpServer()).post('/fake-echo').send({ name: 'fake name' });

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ name: 'fake name' });
  });

  it('answers 413 PAYLOAD_TOO_LARGE with only the code for a body over the size limit', async () => {
    const response = await request(app.getHttpServer())
      .post('/fake-echo')
      .send({ name: 'x'.repeat(200_000) });

    expect(response.status).toBe(413);
    expect(response.body).toEqual({ code: 'PAYLOAD_TOO_LARGE' });
  });

  it('answers 500 INTERNAL_ERROR with only the code when a handler throws an unknown error', async () => {
    const response = await request(app.getHttpServer()).get('/fake-echo/fail');

    expect(response.status).toBe(500);
    expect(response.body).toEqual({ code: 'INTERNAL_ERROR' });
    expect(response.text).not.toContain('fake internal detail');
  });

  it('never echoes the rejected value in a validation error', async () => {
    const response = await request(app.getHttpServer())
      .post('/fake-echo')
      .send({ name: { fake: '<script>fake</script>' } });

    expect(response.status).toBe(400);
    expect(response.text).not.toContain('<script>');
  });

  it('never reflects an unsafe unknown field name in a validation error', async () => {
    const response = await request(app.getHttpServer()).post('/fake-echo').send({ name: 'fake', '<script>k': 1 });

    expect(response.status).toBe(400);
    expect(response.body).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(response.text).not.toContain('<script>');
  });

  it('never echoes the malformed body in a REQUEST_MALFORMED error', async () => {
    const response = await request(app.getHttpServer())
      .post('/fake-echo')
      .set('Content-Type', 'application/json')
      .send('{"<script>fake": unquoted');

    expect(response.status).toBe(400);
    expect(response.text).not.toContain('<script>');
  });
});
