import { describe, expect, it, jest } from '@jest/globals';
import { runSyncIndexes } from '../../../../src/core/cli/sync-indexes.command';
import type {
  IndexSyncMode,
  IndexSyncResult,
  IndexSyncService,
  ModelIndexSync,
} from '../../../../src/core/database/index-sync.service';
import { captureOutput } from '../../../helpers/cli-fixtures';

const IN_SYNC: ModelIndexSync = { model: 'FakeAlpha', status: 'ok', toCreate: [], toDrop: [] };
const WITH_DIFFERENCES: ModelIndexSync = {
  model: 'FakeBeta',
  status: 'ok',
  toCreate: [
    { keys: '{"email":1}', unique: true },
    { keys: '{"createdAt":-1}', name: 'fake_created', unique: false },
    { keys: '{"status":1}', unique: false },
  ],
  toDrop: ['fake_extra_1'],
};

/** A fake service that answers `models` and records the modes it was run with. */
function fakeService(models: readonly ModelIndexSync[]): {
  service: IndexSyncService;
  run: jest.Mock<(mode: IndexSyncMode) => Promise<IndexSyncResult>>;
} {
  const run = jest.fn((mode: IndexSyncMode) => Promise.resolve({ mode, database: 'fake-db', models }));
  const service: Pick<IndexSyncService, 'run'> = { run };
  return { service: service as IndexSyncService, run };
}

function env(overrides: Record<string, string | undefined> = {}): Record<string, unknown> {
  return { ...process.env, ...overrides };
}

describe('runSyncIndexes', () => {
  describe('arguments', () => {
    it('runs a diff by default', async () => {
      const { service, run } = fakeService([IN_SYNC]);

      const exitCode = await runSyncIndexes({
        env: env(),
        argv: [],
        output: captureOutput(),
        connect: () => Promise.resolve(service),
      });

      expect(exitCode).toBe(0);
      expect(run).toHaveBeenCalledWith('diff');
    });

    it('syncs with --apply', async () => {
      const { service, run } = fakeService([IN_SYNC]);

      await runSyncIndexes({
        env: env(),
        argv: ['--apply'],
        output: captureOutput(),
        connect: () => Promise.resolve(service),
      });

      expect(run).toHaveBeenCalledWith('apply');
    });

    it.each([[['--force']], [['extra']], [['--apply=yes']]])(
      'answers a usage error to %j without connecting or echoing it',
      async (argv) => {
        const connect = jest.fn(() => Promise.resolve(fakeService([]).service));
        const output = captureOutput();

        const exitCode = await runSyncIndexes({ env: env(), argv, output, connect });

        expect(exitCode).toBe(2);
        expect(connect).not.toHaveBeenCalled();
        expect(output.lines.error).toEqual([expect.stringContaining('Usage:')]);
      },
    );
  });

  describe('production guard', () => {
    it.each([
      ['no key', {}, []],
      ['only the flag', {}, ['--allow-production']],
      ['only the variable', { CLI_ALLOW_PRODUCTION: 'true' }, ['--apply']],
    ])('refuses production with %s, before connecting', async (_case, extraEnv, argv) => {
      const connect = jest.fn(() => Promise.resolve(fakeService([]).service));
      const output = captureOutput();

      const exitCode = await runSyncIndexes({
        env: env({ NODE_ENV: 'production', ...extraEnv }),
        argv,
        output,
        connect,
      });

      expect(exitCode).toBe(1);
      expect(connect).not.toHaveBeenCalled();
      expect(output.all()).toContain('NODE_ENV is production');
    });

    it('runs in production with both keys', async () => {
      const { service, run } = fakeService([IN_SYNC]);

      const exitCode = await runSyncIndexes({
        env: env({ NODE_ENV: 'production', CLI_ALLOW_PRODUCTION: 'true' }),
        argv: ['--allow-production', '--apply'],
        output: captureOutput(),
        connect: () => Promise.resolve(service),
      });

      expect(exitCode).toBe(0);
      expect(run).toHaveBeenCalledWith('apply');
    });
  });

  describe('output', () => {
    it('says when everything is in sync', async () => {
      const output = captureOutput();

      await runSyncIndexes({
        env: env(),
        argv: [],
        output,
        connect: () => Promise.resolve(fakeService([IN_SYNC]).service),
      });

      expect(output.lines.info).toEqual([
        'Database fake-db, diff mode (nothing is written).',
        'FakeAlpha: in sync.',
        'All indexes in sync (1 models).',
      ]);
      expect(output.lines.error).toEqual([]);
    });

    it('lists the differences of a diff and exits 0', async () => {
      const output = captureOutput();

      const exitCode = await runSyncIndexes({
        env: env(),
        argv: [],
        output,
        connect: () => Promise.resolve(fakeService([IN_SYNC, WITH_DIFFERENCES]).service),
      });

      expect(exitCode).toBe(0);
      expect(output.lines.info).toEqual([
        'Database fake-db, diff mode (nothing is written).',
        'FakeAlpha: in sync.',
        'FakeBeta: to create {"email":1} (unique), {"createdAt":-1} (name fake_created), {"status":1}; to drop fake_extra_1.',
        'Differences: 3 to create, 1 to drop in 2 models. Run again with --apply to sync them.',
      ]);
    });

    it('reports what --apply did', async () => {
      const output = captureOutput();

      const exitCode = await runSyncIndexes({
        env: env(),
        argv: ['--apply'],
        output,
        connect: () => Promise.resolve(fakeService([WITH_DIFFERENCES]).service),
      });

      expect(exitCode).toBe(0);
      expect(output.lines.info).toEqual([
        'Database fake-db, apply mode (syncing indexes).',
        'FakeBeta: created {"email":1} (unique), {"createdAt":-1} (name fake_created), {"status":1}; dropped fake_extra_1.',
        'Synced: 3 created, 1 dropped.',
      ]);
    });

    it('never prints the connection string', async () => {
      const output = captureOutput();

      await runSyncIndexes({
        env: env(),
        argv: [],
        output,
        connect: () => Promise.resolve(fakeService([IN_SYNC]).service),
      });

      expect(output.all()).not.toContain('mongodb://');
    });
  });

  describe('failures', () => {
    it('fails when a model fails, after reporting the others', async () => {
      const output = captureOutput();
      const failed: ModelIndexSync = { model: 'FakeGamma', status: 'failed', error: new Error('fake index failure') };

      const exitCode = await runSyncIndexes({
        env: env(),
        argv: ['--apply'],
        output,
        connect: () => Promise.resolve(fakeService([IN_SYNC, failed]).service),
      });

      expect(exitCode).toBe(1);
      expect(output.lines.info).toContain('FakeAlpha: in sync.');
      expect(output.lines.error).toEqual([
        'FakeGamma: failed: Error: fake index failure',
        '1 model(s) failed; 0 to create, 0 to drop in 2 models among the rest.',
      ]);
    });

    it('hides the message of a MongoDB driver error', async () => {
      const output = captureOutput();
      const driverError = new Error('fake host db.example.test unreachable');
      driverError.name = 'MongoServerError';
      const failed: ModelIndexSync = { model: 'FakeGamma', status: 'failed', error: driverError };

      await runSyncIndexes({
        env: env(),
        argv: [],
        output,
        connect: () => Promise.resolve(fakeService([failed]).service),
      });

      expect(output.all()).not.toContain('db.example.test');
    });

    it('reports a failure to connect as one line, without throwing', async () => {
      const output = captureOutput();

      const exitCode = await runSyncIndexes({
        env: env(),
        argv: [],
        output,
        connect: () => Promise.reject(new Error('fake connection failure')),
      });

      expect(exitCode).toBe(1);
      expect(output.lines.error).toEqual(['Index sync failed: Error: fake connection failure']);
    });
  });
});
