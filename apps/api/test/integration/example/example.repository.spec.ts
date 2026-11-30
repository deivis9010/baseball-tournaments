import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../src/common/database/duplicate-key-error';
import { AppConfigModule } from '../../../src/core/config/config.module';
import { DatabaseModule } from '../../../src/core/database/database.module';
import { ExampleModule } from '../../../src/core/example/example.module';
import { ExampleRepository } from '../../../src/core/example/example.repository';
import {
  EXAMPLE_DESCRIPTION_MAX_LENGTH,
  EXAMPLE_NAME_MAX_LENGTH,
  Example,
} from '../../../src/core/example/schemas/example.schema';
import { buildExampleInput } from '../../builders/example.builder';

const MISSING_ID = new Types.ObjectId().toHexString();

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

  it('has a unique index on name', async () => {
    const indexes = await exampleModel.listIndexes();

    expect(indexes).toEqual(expect.arrayContaining([expect.objectContaining({ key: { name: 1 }, unique: true })]));
  });

  it('creates an example and reads it back by id', async () => {
    const input = buildExampleInput();

    const created = await repository.create(input);
    const found = await repository.findById(created.id);

    expect(found).toEqual(created);
    expect(created).toMatchObject({ name: input.name, description: input.description });
  });

  it('returns a plain record with a string id and no internal keys', async () => {
    const created = await repository.create(buildExampleInput());
    const found = await repository.findById(created.id);

    for (const record of [created, found]) {
      expect(Object.keys(record ?? {}).sort()).toEqual(['createdAt', 'description', 'id', 'name', 'updatedAt']);
      expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
      expect(typeof record?.id).toBe('string');
    }
  });

  it('omits description when the example has none', async () => {
    const created = await repository.create({ name: 'Example without description' });

    expect(created).not.toHaveProperty('description');
  });

  it('trims the name', async () => {
    const created = await repository.create(buildExampleInput({ name: '  Example trimmed  ' }));

    expect(created.name).toBe('Example trimmed');
  });

  it('rejects a name longer than the maximum with a Mongoose ValidationError', async () => {
    const input = buildExampleInput({ name: 'x'.repeat(EXAMPLE_NAME_MAX_LENGTH + 1) });

    const error = await errorOf(repository.create(input));

    expect(error).toMatchObject({ name: 'ValidationError', errors: { name: { kind: 'maxlength' } } });
  });

  it('rejects a description longer than the maximum with a Mongoose ValidationError', async () => {
    const input = buildExampleInput({ description: 'x'.repeat(EXAMPLE_DESCRIPTION_MAX_LENGTH + 1) });

    const error = await errorOf(repository.create(input));

    expect(error).toMatchObject({ name: 'ValidationError', errors: { description: { kind: 'maxlength' } } });
  });

  it('rejects a name that is empty after trimming', async () => {
    const error = await errorOf(repository.create(buildExampleInput({ name: '   ' })));

    expect(error).toMatchObject({ name: 'ValidationError', errors: { name: { kind: 'required' } } });
  });

  it('rejects a duplicate name on create with a DuplicateKeyError on name', async () => {
    const existing = await repository.create(buildExampleInput());

    const error = await errorOf(repository.create(buildExampleInput({ name: existing.name })));

    expect(error).toBeInstanceOf(DuplicateKeyError);
    expect(error).toMatchObject({ fields: ['name'] });
  });

  it('rejects a duplicate name on update with a DuplicateKeyError', async () => {
    const existing = await repository.create(buildExampleInput());
    const other = await repository.create(buildExampleInput());

    const error = await errorOf(repository.update(other.id, { name: existing.name }));

    expect(error).toBeInstanceOf(DuplicateKeyError);
  });

  it('returns null when finding a missing id', async () => {
    expect(await repository.findById(MISSING_ID)).toBeNull();
  });

  it('updates the given fields and returns the updated record', async () => {
    const created = await repository.create(buildExampleInput());

    const updated = await repository.update(created.id, { name: '  Example renamed  ' });

    expect(updated).toMatchObject({ id: created.id, name: 'Example renamed', description: created.description });
  });

  it('runs the schema validators on update', async () => {
    const created = await repository.create(buildExampleInput());

    const error = await errorOf(repository.update(created.id, { name: 'x'.repeat(EXAMPLE_NAME_MAX_LENGTH + 1) }));

    expect(error).toMatchObject({ name: 'ValidationError' });
  });

  it('removes the description from the document when the update sets it to null', async () => {
    const created = await repository.create(buildExampleInput());

    const updated = await repository.update(created.id, { description: null });

    const stored = await exampleModel.collection.findOne({ _id: new Types.ObjectId(created.id) });
    expect(updated).not.toHaveProperty('description');
    expect(stored).not.toHaveProperty('description');
  });

  it('removes the description and sets the name in the same update', async () => {
    const created = await repository.create(buildExampleInput());

    const updated = await repository.update(created.id, { name: 'Example renamed', description: null });

    expect(updated).toMatchObject({ name: 'Example renamed' });
    expect(updated).not.toHaveProperty('description');
  });

  it('never stores an empty description on create', async () => {
    const error = await errorOf(repository.create(buildExampleInput({ description: '' })));

    expect(error).toMatchObject({ name: 'ValidationError', errors: { description: { kind: 'minlength' } } });
  });

  it('never stores an empty description on update', async () => {
    const created = await repository.create(buildExampleInput());

    const error = await errorOf(repository.update(created.id, { description: '' }));

    expect(error).toMatchObject({ name: 'ValidationError', errors: { description: { kind: 'minlength' } } });
  });

  it('returns null when updating a missing id', async () => {
    expect(await repository.update(MISSING_ID, { name: 'Example missing' })).toBeNull();
  });

  it('sets the timestamps on create and moves updatedAt on update', async () => {
    const created = await repository.create(buildExampleInput());
    await new Promise((resolve) => setTimeout(resolve, 5));

    const updated = await repository.update(created.id, { description: 'Fake new description' });

    expect(created.createdAt).toBeInstanceOf(Date);
    expect(created.updatedAt).toEqual(created.createdAt);
    expect(updated?.createdAt).toEqual(created.createdAt);
    expect(updated?.updatedAt.getTime()).toBeGreaterThan(created.updatedAt.getTime());
  });

  it('deletes an example and reports it', async () => {
    const created = await repository.create(buildExampleInput());

    const deleted = await repository.delete(created.id);

    expect(deleted).toBe(true);
    expect(await repository.findById(created.id)).toBeNull();
  });

  it('returns false when deleting a missing id', async () => {
    expect(await repository.delete(MISSING_ID)).toBe(false);
  });

  it('returns a page with the total, newest first', async () => {
    const created = [];
    for (let index = 0; index < 5; index += 1) {
      created.push(await repository.create(buildExampleInput()));
    }

    const page = await repository.findPage({ page: 2, limit: 2 });

    expect(page.total).toBe(5);
    expect(page.items.map((item) => item.id)).toEqual([created[2]?.id, created[1]?.id]);
  });

  it('breaks createdAt ties by id, so pages never overlap', async () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const ids = [new Types.ObjectId(), new Types.ObjectId(), new Types.ObjectId()];
    await exampleModel.collection.insertMany(
      ids.map((_id, index) => ({ _id, name: `Example tie ${String(index)}`, createdAt, updatedAt: createdAt })),
    );

    const first = await repository.findPage({ page: 1, limit: 2 });
    const second = await repository.findPage({ page: 2, limit: 2 });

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
        name: `Example shuffled ${String(index)}`,
        createdAt,
        updatedAt: createdAt,
      })),
    );
    await exampleModel.collection.dropIndex('createdAt_-1__id_-1');

    try {
      const page = await repository.findPage({ page: 1, limit: ids.length });

      expect(page.items.map((item) => item.id)).toEqual(ids.map((id) => id.toHexString()).reverse());
    } finally {
      await exampleModel.syncIndexes();
    }
  });

  it('returns an empty page past the last one with the total', async () => {
    await repository.create(buildExampleInput());

    const page = await repository.findPage({ page: 3, limit: 10 });

    expect(page).toEqual({ items: [], total: 1 });
  });
});
