import { describe, expect, it } from '@jest/globals';
import { withDatabaseName } from '../../helpers/mongo-test-env';

describe('withDatabaseName', () => {
  it('adds the database to a URI without one, keeping the options', () => {
    const uri = withDatabaseName('mongodb://127.0.0.1:50000/?replicaSet=rs0', 'fake-db');

    expect(uri).toBe('mongodb://127.0.0.1:50000/fake-db?replicaSet=rs0');
  });

  it('replaces the database of a URI with several hosts', () => {
    const uri = withDatabaseName('mongodb://h1:27017,h2:27017/old-db?replicaSet=rs0', 'fake-db');

    expect(uri).toBe('mongodb://h1:27017,h2:27017/fake-db?replicaSet=rs0');
  });

  it('adds the database to a URI without path or options, keeping the credentials', () => {
    const uri = withDatabaseName('mongodb+srv://fake-user:fake-pass@cluster.example', 'fake-db');

    expect(uri).toBe('mongodb+srv://fake-user:fake-pass@cluster.example/fake-db');
  });

  it('rejects a value that is not a URI', () => {
    expect(() => withDatabaseName('fake', 'fake-db')).toThrow('Not a MongoDB URI');
  });
});
