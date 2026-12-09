import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Connection } from 'mongoose';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';

const PROBE_COLLECTION = 'transactionProbes';

describe('TransactionRunner (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let runner: TransactionRunner;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, DatabaseModule],
      providers: [TransactionRunner],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    runner = moduleRef.get(TransactionRunner);
    // A collection cannot be created inside a transaction on every server version; create it first.
    await connection.createCollection(PROBE_COLLECTION);
  });

  beforeEach(async () => {
    await connection.collection(PROBE_COLLECTION).deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  it('commits the writes and returns the result of the work', async () => {
    const result = await runner.run(async (session) => {
      await connection.collection(PROBE_COLLECTION).insertOne({ step: 1 }, { session });
      await connection.collection(PROBE_COLLECTION).insertOne({ step: 2 }, { session });
      return 'done';
    });

    expect(result).toBe('done');
    expect(await connection.collection(PROBE_COLLECTION).countDocuments()).toBe(2);
  });

  it('aborts every write and rethrows the error when the work fails', async () => {
    const failure = new Error('fake failure');

    const outcome = runner.run(async (session) => {
      await connection.collection(PROBE_COLLECTION).insertOne({ step: 1 }, { session });
      throw failure;
    });

    await expect(outcome).rejects.toBe(failure);
    expect(await connection.collection(PROBE_COLLECTION).countDocuments()).toBe(0);
  });
});
