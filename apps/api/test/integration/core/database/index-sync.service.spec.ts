import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, MongooseModule } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Schema } from 'mongoose';
import { runSyncIndexes } from '../../../../src/core/cli/sync-indexes.command';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { IndexSyncService } from '../../../../src/core/database/index-sync.service';
import { captureOutput } from '../../../helpers/cli-fixtures';

/** Throwaway models, only for this suite. */
interface FakeIndexedItem {
  code: string;
  label?: string;
}

const FAKE_INDEXED_ITEM = 'FakeIndexedItem';
const FAKE_PLAIN_ITEM = 'FakePlainItem';
/** Name MongoDB gives the unique index of the schema below. */
const CODE_INDEX = 'code_1';
const EXTRA_INDEX = 'label_1';

const fakeIndexedItemSchema = new Schema<FakeIndexedItem>({ code: String, label: String });
fakeIndexedItemSchema.index({ code: 1 }, { unique: true });
const fakePlainItemSchema = new Schema<FakeIndexedItem>({ code: String });

describe('IndexSyncService (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let service: IndexSyncService;
  let items: Model<FakeIndexedItem>;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        AppConfigModule,
        DatabaseModule,
        MongooseModule.forFeature([
          { name: FAKE_PLAIN_ITEM, schema: fakePlainItemSchema },
          { name: FAKE_INDEXED_ITEM, schema: fakeIndexedItemSchema },
        ]),
      ],
      providers: [IndexSyncService],
    }).compile();
    await moduleRef.init();
    connection = moduleRef.get<Connection>(getConnectionToken());
    service = moduleRef.get(IndexSyncService);
    items = connection.model<FakeIndexedItem>(FAKE_INDEXED_ITEM);
    await Promise.all(connection.modelNames().map((name) => connection.model(name).init()));
  });

  beforeEach(async () => {
    // Back to the schema's indexes (`autoIndex` built them at startup in the test environment).
    await items.syncIndexes();
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  async function indexNames(): Promise<string[]> {
    const indexes: unknown[] = await items.listIndexes();
    return indexes
      .map((index) => (typeof index === 'object' && index !== null && 'name' in index ? String(index.name) : ''))
      .sort();
  }

  function resultOf(result: Awaited<ReturnType<IndexSyncService['run']>>, model: string): unknown {
    return result.models.find((entry) => entry.model === model);
  }

  it('lists every model of the connection in name order', () => {
    expect(service.modelNames()).toEqual([FAKE_INDEXED_ITEM, FAKE_PLAIN_ITEM]);
  });

  it('reports nothing to do when MongoDB matches the schemas', async () => {
    const result = await service.run('diff');

    expect(result.models).toEqual([
      { model: FAKE_INDEXED_ITEM, status: 'ok', toCreate: [], toDrop: [] },
      { model: FAKE_PLAIN_ITEM, status: 'ok', toCreate: [], toDrop: [] },
    ]);
  });

  it('reports a missing index in diff mode without creating it', async () => {
    await items.collection.dropIndex(CODE_INDEX);

    const result = await service.run('diff');

    expect(resultOf(result, FAKE_INDEXED_ITEM)).toEqual({
      model: FAKE_INDEXED_ITEM,
      status: 'ok',
      toCreate: [{ keys: '{"code":1}', unique: true }],
      toDrop: [],
    });
    expect(await indexNames()).toEqual(['_id_']);
  });

  it('creates a missing index in apply mode', async () => {
    await items.collection.dropIndex(CODE_INDEX);

    const result = await service.run('apply');

    expect(resultOf(result, FAKE_INDEXED_ITEM)).toMatchObject({ toCreate: [{ keys: '{"code":1}', unique: true }] });
    expect(await indexNames()).toEqual(['_id_', CODE_INDEX]);
  });

  it('reports an index the schema does not declare in diff mode without dropping it', async () => {
    await items.collection.createIndex({ label: 1 });

    const result = await service.run('diff');

    expect(resultOf(result, FAKE_INDEXED_ITEM)).toMatchObject({ toCreate: [], toDrop: [EXTRA_INDEX] });
    expect(await indexNames()).toEqual(['_id_', CODE_INDEX, EXTRA_INDEX]);
  });

  it('drops an index the schema does not declare in apply mode', async () => {
    await items.collection.createIndex({ label: 1 });

    await service.run('apply');

    expect(await indexNames()).toEqual(['_id_', CODE_INDEX]);
  });

  it('reports an index whose options differ from the schema as one to drop and one to create', async () => {
    await items.collection.dropIndex(CODE_INDEX);
    await items.collection.createIndex({ code: 1 }, { name: CODE_INDEX }, undefined);

    const result = await service.run('diff');

    expect(resultOf(result, FAKE_INDEXED_ITEM)).toEqual({
      model: FAKE_INDEXED_ITEM,
      status: 'ok',
      toCreate: [{ keys: '{"code":1}', unique: true }],
      toDrop: [CODE_INDEX],
    });
  });

  it('rebuilds an index whose options differ from the schema in apply mode', async () => {
    await items.collection.dropIndex(CODE_INDEX);
    await items.collection.createIndex({ code: 1 }, { name: CODE_INDEX }, undefined);

    await service.run('apply');

    const indexes: unknown[] = await items.listIndexes();
    expect(indexes).toContainEqual(expect.objectContaining({ name: CODE_INDEX, unique: true }));
    expect((await service.run('diff')).models).toContainEqual({
      model: FAKE_INDEXED_ITEM,
      status: 'ok',
      toCreate: [],
      toDrop: [],
    });
  });

  it('reports a unique index that cannot be built as a failed model and goes on with the rest', async () => {
    await items.collection.dropIndex(CODE_INDEX);
    await items.collection.insertMany([{ code: 'fake-dup' }, { code: 'fake-dup' }]);
    const output = captureOutput();

    const exitCode = await runSyncIndexes({
      env: process.env,
      argv: ['--apply'],
      output,
      connect: () => Promise.resolve(service),
    });

    expect(exitCode).toBe(1);
    expect(output.lines.error[0]).toMatch(new RegExp(`^${FAKE_INDEXED_ITEM}: failed: `));
    expect(output.all()).not.toContain('fake-dup');
    expect(output.lines.info).toContain(`${FAKE_PLAIN_ITEM}: in sync.`);
    await items.deleteMany({});
  });

  it('prints the diff through the command and exits 0, leaving the index missing', async () => {
    await items.collection.dropIndex(CODE_INDEX);
    const output = captureOutput();

    const exitCode = await runSyncIndexes({
      env: process.env,
      argv: [],
      output,
      connect: () => Promise.resolve(service),
    });

    expect(exitCode).toBe(0);
    expect(output.lines.info).toContain(`${FAKE_INDEXED_ITEM}: to create {"code":1} (unique).`);
    expect(await indexNames()).toEqual(['_id_']);
  });
});
