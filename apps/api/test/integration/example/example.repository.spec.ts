import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../src/common/database/duplicate-key-error';
import { AppConfigModule } from '../../../src/core/config/config.module';
import { DatabaseModule } from '../../../src/core/database/database.module';
import { ExampleModule } from '../../../src/core/example/example.module';
import { ExampleRepository } from '../../../src/core/example/example.repository';
import type { CreateExampleData, CreateExampleInput } from '../../../src/core/example/example.types';
import {
  EXAMPLE_DESCRIPTION_MAX_LENGTH,
  EXAMPLE_NAME_MAX_LENGTH,
  Example,
} from '../../../src/core/example/schemas/example.schema';
import { buildExampleInput } from '../../builders/example.builder';

const MISSING_ID = new Types.ObjectId().toHexString();
const ORGANIZATION_A = new Types.ObjectId().toHexString();
const ORGANIZATION_B = new Types.ObjectId().toHexString();

/** Fake data of an example of `organizationId` (organization A unless said otherwise). */
function buildData(overrides: Partial<CreateExampleInput> = {}, organizationId = ORGANIZATION_A): CreateExampleData {
  return { ...buildExampleInput(overrides), organizationId };
}

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('ExampleRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let exampleModel: Model<Example>;
  let repository: ExampleRepository;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({ imports: [AppConfigModule, DatabaseModule, ExampleModule] }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    exampleModel = moduleRef.get<Model<Example>>(getModelToken(Example.name));
    repository = moduleRef.get(ExampleRepository);
    await exampleModel.syncIndexes();
  });

  beforeEach(async () => {
    await exampleModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  it('has a unique index on name inside the organization, and none on name alone', async () => {
    const indexes = await exampleModel.listIndexes();

    expect(indexes).toEqual(
      expect.arrayContaining([expect.objectContaining({ key: { organizationId: 1, name: 1 }, unique: true })]),
    );
    expect(indexes).not.toEqual(expect.arrayContaining([expect.objectContaining({ key: { name: 1 } })]));
  });

  it('allows the same name in two organizations', async () => {
    const inA = await repository.create(buildData({ name: 'Fake shared name' }));

    const inB = await repository.create(buildData({ name: 'Fake shared name' }, ORGANIZATION_B));

    expect(inB).toMatchObject({ name: inA.name, organizationId: ORGANIZATION_B });
  });

  it('does not find, update or delete an example of another organization', async () => {
    const ofB = await repository.create(buildData({}, ORGANIZATION_B));

    const found = await repository.findById(ORGANIZATION_A, ofB.id);
    const updated = await repository.update(ORGANIZATION_A, ofB.id, { name: 'Fake hijacked name' });
    const deleted = await repository.delete(ORGANIZATION_A, ofB.id);

    expect(found).toBeNull();
    expect(updated).toBeNull();
    expect(deleted).toBe(false);
    expect(await repository.findById(ORGANIZATION_B, ofB.id)).toEqual(ofB);
  });

  it('pages and counts only the examples of the organization', async () => {
    const ofA = await repository.create(buildData());
    await repository.create(buildData({}, ORGANIZATION_B));

    const page = await repository.findPage(ORGANIZATION_A, { page: 1, limit: 10 });

    expect(page).toEqual({ items: [ofA], total: 1 });
  });

  it('creates an example and reads it back by id', async () => {
    const input = buildData();

    const created = await repository.create(input);
    const found = await repository.findById(ORGANIZATION_A, created.id);

    expect(found).toEqual(created);
    expect(created).toMatchObject({ name: input.name, description: input.description });
  });

  it('returns a plain record with a string id and no internal keys', async () => {
    const created = await repository.create(buildData());
    const found = await repository.findById(ORGANIZATION_A, created.id);

    for (const record of [created, found]) {
      expect(Object.keys(record ?? {}).sort()).toEqual([
        'createdAt',
        'description',
        'id',
        'name',
        'organizationId',
        'updatedAt',
      ]);
      expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
      expect(typeof record?.id).toBe('string');
    }
  });

  it('omits description when the example has none', async () => {
    const created = await repository.create({ name: 'Example without description', organizationId: ORGANIZATION_A });

    expect(created).not.toHaveProperty('description');
  });

  it('trims the name', async () => {
    const created = await repository.create(buildData({ name: '  Example trimmed  ' }));

    expect(created.name).toBe('Example trimmed');
  });

  it('rejects a name longer than the maximum with a Mongoose ValidationError', async () => {
    const input = buildData({ name: 'x'.repeat(EXAMPLE_NAME_MAX_LENGTH + 1) });

    const error = await errorOf(repository.create(input));

    expect(error).toMatchObject({ name: 'ValidationError', errors: { name: { kind: 'maxlength' } } });
  });

  it('rejects a description longer than the maximum with a Mongoose ValidationError', async () => {
    const input = buildData({ description: 'x'.repeat(EXAMPLE_DESCRIPTION_MAX_LENGTH + 1) });

    const error = await errorOf(repository.create(input));

    expect(error).toMatchObject({ name: 'ValidationError', errors: { description: { kind: 'maxlength' } } });
  });

  it('rejects a name that is empty after trimming', async () => {
    const error = await errorOf(repository.create(buildData({ name: '   ' })));

    expect(error).toMatchObject({ name: 'ValidationError', errors: { name: { kind: 'required' } } });
  });

  it('rejects a duplicate name in the organization on create with a DuplicateKeyError on its index fields', async () => {
    const existing = await repository.create(buildData());

    const error = await errorOf(repository.create(buildData({ name: existing.name })));

    expect(error).toBeInstanceOf(DuplicateKeyError);
    expect(error).toMatchObject({ fields: ['organizationId', 'name'] });
  });

  it('rejects a duplicate name on update with a DuplicateKeyError', async () => {
    const existing = await repository.create(buildData());
    const other = await repository.create(buildData());

    const error = await errorOf(repository.update(ORGANIZATION_A, other.id, { name: existing.name }));

    expect(error).toBeInstanceOf(DuplicateKeyError);
  });

  it('returns null when finding a missing id', async () => {
    expect(await repository.findById(ORGANIZATION_A, MISSING_ID)).toBeNull();
  });

  it('updates the given fields and returns the updated record', async () => {
    const created = await repository.create(buildData());

    const updated = await repository.update(ORGANIZATION_A, created.id, { name: '  Example renamed  ' });

    expect(updated).toMatchObject({ id: created.id, name: 'Example renamed', description: created.description });
  });

  it('runs the schema validators on update', async () => {
    const created = await repository.create(buildData());

    const error = await errorOf(
      repository.update(ORGANIZATION_A, created.id, { name: 'x'.repeat(EXAMPLE_NAME_MAX_LENGTH + 1) }),
    );

    expect(error).toMatchObject({ name: 'ValidationError' });
  });

  it('removes the description from the document when the update sets it to null', async () => {
    const created = await repository.create(buildData());

    const updated = await repository.update(ORGANIZATION_A, created.id, { description: null });

    const stored = await exampleModel.collection.findOne({ _id: new Types.ObjectId(created.id) });
    expect(updated).not.toHaveProperty('description');
    expect(stored).not.toHaveProperty('description');
  });

  it('removes the description and sets the name in the same update', async () => {
    const created = await repository.create(buildData());

    const updated = await repository.update(ORGANIZATION_A, created.id, { name: 'Example renamed', description: null });

    expect(updated).toMatchObject({ name: 'Example renamed' });
    expect(updated).not.toHaveProperty('description');
  });

  it('never stores an empty description on create', async () => {
    const error = await errorOf(repository.create(buildData({ description: '' })));

    expect(error).toMatchObject({ name: 'ValidationError', errors: { description: { kind: 'minlength' } } });
  });

  it('never stores an empty description on update', async () => {
    const created = await repository.create(buildData());

    const error = await errorOf(repository.update(ORGANIZATION_A, created.id, { description: '' }));

    expect(error).toMatchObject({ name: 'ValidationError', errors: { description: { kind: 'minlength' } } });
  });

  it('returns null when updating a missing id', async () => {
    expect(await repository.update(ORGANIZATION_A, MISSING_ID, { name: 'Example missing' })).toBeNull();
  });

  it('sets the timestamps on create and moves updatedAt on update', async () => {
    const created = await repository.create(buildData());
    await new Promise((resolve) => setTimeout(resolve, 5));

    const updated = await repository.update(ORGANIZATION_A, created.id, { description: 'Fake new description' });

    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.updatedAt).toEqual(created.createdAt);
    expect(updated?.createdAt).toEqual(created.createdAt);
    expect(updated?.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
  });

  it('deletes an example and reports it', async () => {
    const created = await repository.create(buildData());

    const deleted = await repository.delete(ORGANIZATION_A, created.id);

    expect(deleted).toBe(true);
    expect(await repository.findById(ORGANIZATION_A, created.id)).toBeNull();
  });

  it('returns false when deleting a missing id', async () => {
    expect(await repository.delete(ORGANIZATION_A, MISSING_ID)).toBe(false);
  });

  it('returns a page with the total, newest first', async () => {
    const created = [];
    for (let index = 0; index < 5; index += 1) {
      created.push(await repository.create(buildData()));
    }

    const page = await repository.findPage(ORGANIZATION_A, { page: 2, limit: 2 });

    expect(page.total).toBe(5);
    expect(page.items.map((item) => item.id)).toEqual([created[2]?.id, created[1]?.id]);
  });

  it('breaks createdAt ties by id, so pages never overlap', async () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const ids = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
    await exampleModel.collection.insertMany(
      ids.map((_id, index) => ({
        _id,
        organizationId: new Types.ObjectId(ORGANIZATION_A),
        name: `Example tie ${String(index)}`,
        createdAt,
        updatedAt: createdAt,
      })),
    );

    const first = await repository.findPage(ORGANIZATION_A, { page: 1, limit: 2 });
    const second = await repository.findPage(ORGANIZATION_A, { page: 2, limit: 2 });

    const expected = ids.map((id) => id.toHexString()).reverse();
    expect([...first.items, ...second.items].map((item) => item.id)).toEqual(expected);
  });

  it('breaks createdAt ties by id in the query itself, not through the supporting index', async () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const ids = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
    const shuffled = [ids[2], ids[0], ids[3], ids[1]].filter((id) => id !== undefined);
    await exampleModel.collection.insertMany(
      shuffled.map((_id, index) => ({
        _id,
        organizationId: new Types.ObjectId(ORGANIZATION_A),
        name: `Example shuffled ${String(index)}`,
        createdAt,
        updatedAt: createdAt,
      })),
    );
    await exampleModel.collection.dropIndex('organizationId_1_createdAt_-1__id_-1');

    try {
      const page = await repository.findPage(ORGANIZATION_A, { page: 1, limit: ids.length });

      expect(page.items.map((item) => item.id)).toEqual(ids.map((id) => id.toHexString()).reverse());
    } finally {
      await exampleModel.syncIndexes();
    }
  });

  it('returns an empty page past the last one with the total', async () => {
    await repository.create(buildData());

    const page = await repository.findPage(ORGANIZATION_A, { page: 3, limit: 10 });

    expect(page).toEqual({ items: [], total: 1 });
  });
});
