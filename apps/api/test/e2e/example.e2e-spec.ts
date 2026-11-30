import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Connection, Model } from 'mongoose';
import request from 'supertest';
import type { ExampleResponse } from '../../src/core/example/dto/example-response.dto';
import type { CreateExampleInput } from '../../src/core/example/example.types';
import { EXAMPLE_NAME_MAX_LENGTH, Example } from '../../src/core/example/schemas/example.schema';
import { buildExampleInput } from '../builders/example.builder';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';

const ROUTE = '/api/examples';
const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const INVALID_ID = 'fake-id';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Narrows a response body to an example, failing the test when it has another shape. */
function exampleOf(body: unknown): ExampleResponse {
  if (
    !isRecord(body) ||
    typeof body.id !== 'string' ||
    typeof body.name !== 'string' ||
    typeof body.createdAt !== 'string' ||
    typeof body.updatedAt !== 'string'
  ) {
    throw new Error('expected an example body');
  }
  return {
    id: body.id,
    name: body.name,
    ...(typeof body.description === 'string' ? { description: body.description } : {}),
    createdAt: body.createdAt,
    updatedAt: body.updatedAt,
  };
}

describe('Examples (e2e)', () => {
  let app: NestExpressApplication;
  let exampleModel: Model<Example>;

  /** Creates an example through the API and returns it. */
  async function createExample(overrides: Partial<CreateExampleInput> = {}): Promise<ExampleResponse> {
    const response = await request(app.getHttpServer()).post(ROUTE).send(buildExampleInput(overrides)).expect(201);
    const body: unknown = response.body;
    return exampleOf(body);
  }

  beforeAll(async () => {
    app = await createTestApp();
    exampleModel = app.get<Model<Example>>(getModelToken(Example.name));
    // The 409 tests need the unique index on name.
    await exampleModel.syncIndexes();
  });

  beforeEach(async () => {
    await exampleModel.deleteMany({});
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  // TODO(H6): the session guard, roles and organization membership do not exist yet. Add, for every
  // route: 401 UNAUTHENTICATED without a session, 403 FORBIDDEN with a role that may not use it, and
  // 404 EXAMPLE_NOT_FOUND for an example of another organization.
  it.todo('answers 401 UNAUTHENTICATED without a session');
  it.todo('answers 403 FORBIDDEN without the required role');
  it.todo("answers 404 EXAMPLE_NOT_FOUND for another organization's example");

  describe('POST /api/examples', () => {
    it('answers 201 with only the public fields of the created example', async () => {
      const response = await request(app.getHttpServer())
        .post(ROUTE)
        .send({ name: 'Fake example A', description: 'Fake description A' });

      const body: unknown = response.body;
      expect(response.status).toBe(201);
      expect(body).toStrictEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/) as unknown,
        name: 'Fake example A',
        description: 'Fake description A',
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
        updatedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
    });

    it('stores the name and the description trimmed', async () => {
      const response = await request(app.getHttpServer())
        .post(ROUTE)
        .send({ name: '  Fake example B  ', description: ' Fake description B ' });

      const body: unknown = response.body;
      expect(exampleOf(body)).toMatchObject({ name: 'Fake example B', description: 'Fake description B' });
    });

    it('answers 201 without description and stores none when description is only spaces', async () => {
      const response = await request(app.getHttpServer())
        .post(ROUTE)
        .send({ name: 'Fake example E', description: '  ' });

      const body: unknown = response.body;
      const stored = await exampleModel.collection.findOne({ name: 'Fake example E' });
      expect(response.status).toBe(201);
      expect(body).not.toHaveProperty('description');
      expect(stored).not.toHaveProperty('description');
    });

    it('answers 400 VALIDATION_FAILED with details.fields for an unknown field', async () => {
      const response = await request(app.getHttpServer()).post(ROUTE).send({ name: 'Fake example C', extra: 'fake' });

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'extra', constraints: ['whitelistValidation'] }],
      });
    });

    it.each([
      ['name', { name: null }, 'isString'],
      ['description', { name: 'Fake example D', description: null }, 'isString'],
    ])('answers 400 VALIDATION_FAILED for a null %s', async (field, sent, constraint) => {
      const response = await request(app.getHttpServer()).post(ROUTE).send(sent);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      const { details } = expectErrorBody(body, 'VALIDATION_FAILED');
      expect(details).toEqual({
        fields: [expect.objectContaining({ field, constraints: expect.arrayContaining([constraint]) as unknown })],
      });
    });

    it('answers 400 VALIDATION_FAILED for a name of only spaces', async () => {
      const response = await request(app.getHttpServer()).post(ROUTE).send({ name: '    ' });

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'name', constraints: ['isNotEmpty'] }],
      });
    });

    it('answers 400 VALIDATION_FAILED without echoing a name over the maximum length', async () => {
      const tooLong = `Fake-${'z'.repeat(EXAMPLE_NAME_MAX_LENGTH)}`;

      const response = await request(app.getHttpServer()).post(ROUTE).send({ name: tooLong });

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'name', constraints: ['maxLength'] }],
      });
      expect(response.text).not.toContain(tooLong);
    });

    it('answers 409 EXAMPLE_NAME_TAKEN without echoing the duplicate name', async () => {
      await createExample({ name: 'Fake duplicate name' });

      const response = await request(app.getHttpServer()).post(ROUTE).send({ name: 'Fake duplicate name' });

      const body: unknown = response.body;
      expect(response.status).toBe(409);
      expect(body).toStrictEqual({ code: 'EXAMPLE_NAME_TAKEN' });
      expect(response.text).not.toContain('Fake duplicate name');
    });
  });

  describe('GET /api/examples', () => {
    it('answers 200 with the first page, newest first, and the default page and limit', async () => {
      const older = await createExample();
      const newer = await createExample();

      const response = await request(app.getHttpServer()).get(ROUTE);

      const body: unknown = response.body;
      expect(response.status).toBe(200);
      expect(body).toStrictEqual({ items: [newer, older], total: 2, page: 1, limit: 20 });
    });

    it('answers the requested page and limit', async () => {
      const oldest = await createExample();
      await createExample();
      await createExample();

      const response = await request(app.getHttpServer()).get(`${ROUTE}?page=3&limit=1`);

      const body: unknown = response.body;
      expect(response.status).toBe(200);
      expect(body).toStrictEqual({ items: [oldest], total: 3, page: 3, limit: 1 });
    });

    it('answers 400 VALIDATION_FAILED for a limit over the maximum', async () => {
      const response = await request(app.getHttpServer()).get(`${ROUTE}?limit=101`);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'limit', constraints: ['max'] }],
      });
    });
  });

  describe('GET /api/examples/:id', () => {
    it('answers 200 with the example', async () => {
      const created = await createExample();

      const response = await request(app.getHttpServer()).get(`${ROUTE}/${created.id}`);

      const body: unknown = response.body;
      expect(response.status).toBe(200);
      expect(body).toStrictEqual(created);
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await request(app.getHttpServer()).get(`${ROUTE}/${INVALID_ID}`);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'id', constraints: ['isMongoId'] }],
      });
    });

    it('does not echo the rejected id', async () => {
      const response = await request(app.getHttpServer()).get(`${ROUTE}/${INVALID_ID}`);

      expect(response.status).toBe(400);
      expect(response.text).not.toContain(INVALID_ID);
    });

    it('answers 404 EXAMPLE_NOT_FOUND for an id that does not exist', async () => {
      const response = await request(app.getHttpServer()).get(`${ROUTE}/${MISSING_ID}`);

      const body: unknown = response.body;
      expect(response.status).toBe(404);
      expect(body).toStrictEqual({ code: 'EXAMPLE_NOT_FOUND' });
    });
  });

  describe('PATCH /api/examples/:id', () => {
    it('answers 200 with the example updated, keeping the fields not sent', async () => {
      const created = await createExample({ description: 'Fake kept description' });

      const response = await request(app.getHttpServer())
        .patch(`${ROUTE}/${created.id}`)
        .send({ name: '  Fake renamed example ' });

      const body: unknown = response.body;
      expect(response.status).toBe(200);
      expect(exampleOf(body)).toMatchObject({
        id: created.id,
        name: 'Fake renamed example',
        description: 'Fake kept description',
        createdAt: created.createdAt,
      });
    });

    it('answers 200 without description and removes it when description is only spaces', async () => {
      const created = await createExample({ description: 'Fake removed description' });

      const response = await request(app.getHttpServer()).patch(`${ROUTE}/${created.id}`).send({ description: '   ' });

      const body: unknown = response.body;
      const stored = await exampleModel.collection.findOne({ name: created.name });
      expect(response.status).toBe(200);
      expect(body).not.toHaveProperty('description');
      expect(stored).not.toHaveProperty('description');
    });

    it('answers 200 renaming the example and removing its description in the same request', async () => {
      const created = await createExample({ description: 'Fake removed description' });

      const response = await request(app.getHttpServer())
        .patch(`${ROUTE}/${created.id}`)
        .send({ name: 'Fake renamed example F', description: '' });

      const body: unknown = response.body;
      const stored = await exampleModel.collection.findOne({ name: 'Fake renamed example F' });
      expect(response.status).toBe(200);
      expect(exampleOf(body)).toMatchObject({ id: created.id, name: 'Fake renamed example F' });
      expect(body).not.toHaveProperty('description');
      expect(stored).not.toHaveProperty('description');
    });

    it('answers 200 for an empty description on an example that has none, as a real update', async () => {
      const creation = await request(app.getHttpServer()).post(ROUTE).send({ name: 'Fake example G' }).expect(201);
      const creationBody: unknown = creation.body;
      const created = exampleOf(creationBody);

      const response = await request(app.getHttpServer()).patch(`${ROUTE}/${created.id}`).send({ description: '' });

      const body: unknown = response.body;
      expect(response.status).toBe(200);
      expect(exampleOf(body)).toMatchObject({ id: created.id, name: created.name });
      expect(body).not.toHaveProperty('description');
    });

    it('answers 400 VALIDATION_FAILED with atLeastOneField for an empty body', async () => {
      const created = await createExample();

      const response = await request(app.getHttpServer()).patch(`${ROUTE}/${created.id}`).send({});

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [
          { field: 'name', constraints: ['atLeastOneField'] },
          { field: 'description', constraints: ['atLeastOneField'] },
        ],
      });
    });

    it('answers 400 VALIDATION_FAILED with atLeastOneField when no body is sent', async () => {
      const created = await createExample();

      const response = await request(app.getHttpServer()).patch(`${ROUTE}/${created.id}`);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [
          { field: 'name', constraints: ['atLeastOneField'] },
          { field: 'description', constraints: ['atLeastOneField'] },
        ],
      });
    });

    it('answers 400 VALIDATION_FAILED with details.fields for an unknown field', async () => {
      const created = await createExample();

      const response = await request(app.getHttpServer())
        .patch(`${ROUTE}/${created.id}`)
        .send({ name: 'Fake name E', extra: 'fake' });

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'extra', constraints: ['whitelistValidation'] }],
      });
    });

    it.each([
      ['name', { name: null }],
      ['description', { description: null }],
    ])('answers 400 VALIDATION_FAILED for a null %s', async (field, sent) => {
      const created = await createExample();

      const response = await request(app.getHttpServer()).patch(`${ROUTE}/${created.id}`).send(sent);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      const { details } = expectErrorBody(body, 'VALIDATION_FAILED');
      expect(details).toEqual({ fields: [expect.objectContaining({ field }) as unknown] });
    });

    it('answers 400 VALIDATION_FAILED for a name of only spaces', async () => {
      const created = await createExample();

      const response = await request(app.getHttpServer()).patch(`${ROUTE}/${created.id}`).send({ name: '  ' });

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expect(expectErrorBody(body, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'name', constraints: ['isNotEmpty'] }],
      });
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await request(app.getHttpServer()).patch(`${ROUTE}/${INVALID_ID}`).send({ name: 'Fake name' });

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expectErrorBody(body, 'VALIDATION_FAILED');
    });

    it('answers 404 EXAMPLE_NOT_FOUND for an id that does not exist', async () => {
      const response = await request(app.getHttpServer()).patch(`${ROUTE}/${MISSING_ID}`).send({ name: 'Fake name' });

      const body: unknown = response.body;
      expect(response.status).toBe(404);
      expect(body).toStrictEqual({ code: 'EXAMPLE_NOT_FOUND' });
    });

    it('answers 409 EXAMPLE_NAME_TAKEN without echoing the name of another example', async () => {
      await createExample({ name: 'Fake taken name' });
      const other = await createExample();

      const response = await request(app.getHttpServer())
        .patch(`${ROUTE}/${other.id}`)
        .send({ name: 'Fake taken name' });

      const body: unknown = response.body;
      expect(response.status).toBe(409);
      expect(body).toStrictEqual({ code: 'EXAMPLE_NAME_TAKEN' });
      expect(response.text).not.toContain('Fake taken name');
    });
  });

  describe('DELETE /api/examples/:id', () => {
    it('answers 204 with an empty body, and the example is gone', async () => {
      const created = await createExample();

      const response = await request(app.getHttpServer()).delete(`${ROUTE}/${created.id}`);
      const after = await request(app.getHttpServer()).get(`${ROUTE}/${created.id}`);

      expect(response.status).toBe(204);
      expect(response.text).toBe('');
      expect(after.status).toBe(404);
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await request(app.getHttpServer()).delete(`${ROUTE}/${INVALID_ID}`);

      const body: unknown = response.body;
      expect(response.status).toBe(400);
      expectErrorBody(body, 'VALIDATION_FAILED');
    });

    it('answers 404 EXAMPLE_NOT_FOUND for an id that does not exist', async () => {
      const response = await request(app.getHttpServer()).delete(`${ROUTE}/${MISSING_ID}`);

      const body: unknown = response.body;
      expect(response.status).toBe(404);
      expect(body).toStrictEqual({ code: 'EXAMPLE_NOT_FOUND' });
    });
  });
});
