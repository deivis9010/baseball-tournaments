import { describe, expect, it } from '@jest/globals';
import { createConnection, Schema } from 'mongoose';
import { buildMongooseOptions, enforceStrictQuery } from '../../../../src/core/database/mongoose-options';

const FAKE_URI = 'mongodb://localhost:27017/fake-db?replicaSet=rs0';

describe('buildMongooseOptions', () => {
  it('uses the configured URI', () => {
    const options = buildMongooseOptions({ mongodbUri: FAKE_URI, nodeEnv: 'test' });

    expect(options.uri).toBe(FAKE_URI);
  });

  it('sanitizes query filters', () => {
    const options = buildMongooseOptions({ mongodbUri: FAKE_URI, nodeEnv: 'test' });

    expect(options.sanitizeFilter).toBe(true);
  });

  it('fails fast when the server cannot be reached', () => {
    const options = buildMongooseOptions({ mongodbUri: FAKE_URI, nodeEnv: 'test' });

    expect(options).toMatchObject({ serverSelectionTimeoutMS: 5_000, retryAttempts: 3, retryDelay: 1_000 });
  });

  it('never builds indexes at startup in production (the sync-indexes command does)', () => {
    const options = buildMongooseOptions({ mongodbUri: FAKE_URI, nodeEnv: 'production' });

    expect(options.autoIndex).toBe(false);
  });

  it.each(['development', 'test'] as const)('builds indexes at startup in %s', (nodeEnv) => {
    const options = buildMongooseOptions({ mongodbUri: FAKE_URI, nodeEnv });

    expect(options.autoIndex).toBe(true);
  });

  it('keeps the default of autoCreate when no override is given', () => {
    const options = buildMongooseOptions({ mongodbUri: FAKE_URI, nodeEnv: 'test' });

    expect(options).not.toHaveProperty('autoCreate');
  });

  it('applies the autoIndex and autoCreate overrides of a special context', () => {
    const options = buildMongooseOptions(
      { mongodbUri: FAKE_URI, nodeEnv: 'development' },
      { autoIndex: false, autoCreate: false },
    );

    expect(options).toMatchObject({ autoIndex: false, autoCreate: false, sanitizeFilter: true });
  });
});

describe('enforceStrictQuery', () => {
  it('makes every schema compiled on the connection throw on unknown filter keys', () => {
    // Never opened: compiling a model does not need a server.
    const connection = createConnection();
    enforceStrictQuery(connection);

    const model = connection.model('FakeStrictItem', new Schema({ name: String }));

    expect(model.schema.get('strictQuery')).toBe('throw');
  });
});
