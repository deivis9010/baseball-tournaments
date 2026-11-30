import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Schema, trusted } from 'mongoose';
import { isDuplicateKeyError } from '../../../../src/common/database/is-duplicate-key-error';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';

/** Throwaway model, only for this suite (no real collection exists yet). */
interface FakeItem {
  name: string;
  /** Free-form value, so a literal object filter reaches the server instead of failing to cast. */
  extra?: unknown;
}

const fakeItemSchema = new Schema<FakeItem>({ name: String, extra: Schema.Types.Mixed });
fakeItemSchema.index({ name: 1 }, { unique: true });

/** A filter as it would arrive from untrusted input (parsed JSON), not typed by our code. */
function untrustedFilter(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== 'object' || parsed === null) throw new Error('expected an object');
  return { ...parsed };
}

describe('DatabaseModule (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let fakeItems: Model<FakeItem>;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({ imports: [AppConfigModule, DatabaseModule] }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    fakeItems = connection.model<FakeItem>('FakeItem', fakeItemSchema);
    await fakeItems.init();
  });

  beforeEach(async () => {
    await fakeItems.deleteMany({});
    await fakeItems.create([
      { name: 'fake-alpha', extra: 'fake' },
      { name: 'fake-beta', extra: 'fake' },
    ]);
  });

  afterAll(async () => {
    // Each test file has its own database; dropping it keeps a real MONGODB_TEST_URI server clean.
    await connection.dropDatabase();
    await moduleRef.close();
  });

  it('connects to the configured database', () => {
    expect(connection.readyState).toBe(1);
  });

  it('matches an operator object of an untrusted filter as a literal value, not as an operator', async () => {
    // Run as an operator, `$exists` would match both documents.
    const filter = untrustedFilter('{ "extra": { "$exists": true } }');

    const found = await fakeItems.find(filter);

    expect(found).toEqual([]);
  });

  it('never runs an operator object of an untrusted filter as a query operator', async () => {
    const filter = untrustedFilter('{ "name": { "$gt": "" } }');

    // The literal `{ $gt: '' }` is not a string, so the query fails instead of matching every name.
    await expect(fakeItems.find(filter)).rejects.toMatchObject({ name: 'CastError' });
  });

  it('rejects a top-level $where in an untrusted filter', async () => {
    const filter = untrustedFilter('{ "$where": "this.name.length > 0" }');

    await expect(fakeItems.find(filter)).rejects.toThrow('$where is not allowed with sanitizeFilter');
  });

  it('still runs an operator our code marks as trusted', async () => {
    const found = await fakeItems.find({ name: trusted({ $gt: '' }) });

    expect(found).toHaveLength(2);
  });

  it('rejects a filter on a field that is not in the schema', async () => {
    const filter = untrustedFilter('{ "fakeUnknownField": "fake" }');

    await expect(fakeItems.find(filter)).rejects.toThrow('fakeUnknownField');
  });

  it('reports a unique index violation as a duplicate key error', async () => {
    const error: unknown = await fakeItems.create({ name: 'fake-alpha' }).catch((caught: unknown) => caught);

    expect(isDuplicateKeyError(error)).toBe(true);
  });
});
