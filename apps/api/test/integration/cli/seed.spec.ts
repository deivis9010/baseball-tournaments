import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { Model } from 'mongoose';
import { CORE_AUDIT_ACTIONS } from '../../../src/core/audit-log/audit-actions';
import { AuditLog } from '../../../src/core/audit-log/schemas/audit-log.schema';
import type { CommandContexts } from '../../../src/core/cli/cli-command';
import { runSeed } from '../../../src/core/cli/seed.command';
import { SEED_ORGANIZATION, SeedService } from '../../../src/core/cli/seed.service';
import { Membership } from '../../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../../src/core/organizations/schemas/organization.schema';
import { PasswordHasher } from '../../../src/core/users/password-hasher';
import { User } from '../../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../../src/core/users/users.repository';
import { captureOutput, openCliTestContext, recordProcessStreams } from '../../helpers/cli-fixtures';

/** Fake credentials, only for these tests. */
const ADMIN_EMAIL = 'seed-admin@example.test';
const ADMIN_PASSWORD = 'fake-seed-password-for-tests-1';
const SHORT_PASSWORD = 'fake-short1';

/** The test environment (`set-test-env.ts`) plus the seed variables. */
function seedEnv(overrides: Record<string, string | undefined> = {}): Record<string, unknown> {
  return { ...process.env, SEED_ADMIN_EMAIL: ADMIN_EMAIL, SEED_ADMIN_PASSWORD: ADMIN_PASSWORD, ...overrides };
}

describe('seed command (integration)', () => {
  let contexts: CommandContexts;
  let service: SeedService;
  let users: UsersRepository;
  let hasher: PasswordHasher;
  let userModel: Model<User>;
  let organizationModel: Model<Organization>;
  let membershipModel: Model<Membership>;
  let auditLogModel: Model<AuditLog>;
  let dropDatabase: () => Promise<void>;

  beforeAll(async () => {
    const opened = await openCliTestContext();
    contexts = opened.contexts;
    service = opened.context.get(SeedService);
    users = opened.context.get(UsersRepository, { strict: false });
    hasher = opened.context.get(PasswordHasher, { strict: false });
    userModel = opened.model<User>(User.name);
    organizationModel = opened.model<Organization>(Organization.name);
    membershipModel = opened.model<Membership>(Membership.name);
    auditLogModel = opened.model<AuditLog>(AuditLog.name);
    dropDatabase = () => opened.connection.dropDatabase();
  });

  beforeEach(async () => {
    await Promise.all([
      userModel.deleteMany({}),
      organizationModel.deleteMany({}),
      membershipModel.deleteMany({}),
      auditLogModel.deleteMany({}),
    ]);
  });

  afterAll(async () => {
    await dropDatabase();
    await contexts.closeAll();
  });

  const connect = jest.fn(() => Promise.resolve(service));

  async function storedHashOf(email: string): Promise<string | undefined> {
    const found = await userModel.findOne({ email }).select('+passwordHash').lean().exec();
    return found?.passwordHash;
  }

  async function countAll(): Promise<number[]> {
    return Promise.all([
      userModel.countDocuments().exec(),
      organizationModel.countDocuments().exec(),
      membershipModel.countDocuments().exec(),
      auditLogModel.countDocuments().exec(),
    ]);
  }

  describe('on an empty database', () => {
    it('creates a super admin that must change its password, with the seed password hashed', async () => {
      const output = captureOutput();

      const exitCode = await runSeed({ env: seedEnv(), argv: [], output, connect });

      expect(exitCode).toBe(0);
      const admin = await users.findByEmail(ADMIN_EMAIL);
      expect(admin).toMatchObject({ platformRoles: ['superAdmin'], mustChangePassword: true, status: 'active' });
      const hash = await storedHashOf(ADMIN_EMAIL);
      expect(hash).toMatch(/^\$argon2id\$/);
      expect(await hasher.verify(hash ?? '', ADMIN_PASSWORD)).toBe(true);
    });

    it('stores the admin email normalized', async () => {
      const exitCode = await runSeed({
        env: seedEnv({ SEED_ADMIN_EMAIL: 'Seed-Admin@Example.TEST' }),
        argv: [],
        output: captureOutput(),
        connect,
      });

      expect(exitCode).toBe(0);
      expect(await userModel.find({}, { email: 1 }).lean().exec()).toEqual([
        expect.objectContaining({ email: ADMIN_EMAIL }),
      ]);
    });

    it('creates the example organization without a membership for the admin', async () => {
      await runSeed({ env: seedEnv(), argv: [], output: captureOutput(), connect });

      const organizations = await organizationModel.find().lean().exec();
      expect(organizations).toEqual([expect.objectContaining({ ...SEED_ORGANIZATION, status: 'active' })]);
      expect(await membershipModel.countDocuments().exec()).toBe(0);
    });

    it('audits both creations with the system as actor', async () => {
      await runSeed({ env: seedEnv(), argv: [], output: captureOutput(), connect });

      const entries = await auditLogModel.find().sort({ action: 1 }).lean().exec();
      expect(entries).toEqual([
        expect.objectContaining({ action: CORE_AUDIT_ACTIONS.ORGANIZATION_CREATED, actorType: 'system' }),
        expect.objectContaining({ action: CORE_AUDIT_ACTIONS.USER_CREATED, actorType: 'system', reason: 'seed' }),
      ]);
      expect(entries.every((entry) => entry.actorId === undefined)).toBe(true);
    });

    it('never prints the password, neither in its output nor on the process streams', async () => {
      const output = captureOutput();

      const { result, written } = await recordProcessStreams(() =>
        runSeed({ env: seedEnv(), argv: [], output, connect }),
      );

      expect(result).toBe(0);
      expect(output.lines.info.length).toBeGreaterThan(0);
      expect(output.all()).not.toContain(ADMIN_PASSWORD);
      expect(output.all()).not.toContain(ADMIN_EMAIL);
      expect(written).not.toContain(ADMIN_PASSWORD);
    });
  });

  describe('run again', () => {
    it('duplicates nothing and writes no new audit entry', async () => {
      await runSeed({ env: seedEnv(), argv: [], output: captureOutput(), connect });
      const before = await countAll();

      const exitCode = await runSeed({ env: seedEnv(), argv: [], output: captureOutput(), connect });

      expect(exitCode).toBe(0);
      expect(await countAll()).toEqual(before);
      expect(before).toEqual([1, 1, 0, 2]);
    });

    it('creates one admin and one organization when two seeds run at once', async () => {
      const runOnce = (): Promise<number> => runSeed({ env: seedEnv(), argv: [], output: captureOutput(), connect });

      const exitCodes = await Promise.all([runOnce(), runOnce(), runOnce()]);

      expect(exitCodes).toEqual([0, 0, 0]);
      expect(await countAll()).toEqual([1, 1, 0, 2]);
    });

    it('never changes the password of the existing admin, even with another seed password', async () => {
      await runSeed({ env: seedEnv(), argv: [], output: captureOutput(), connect });
      const hashBefore = await storedHashOf(ADMIN_EMAIL);

      const exitCode = await runSeed({
        env: seedEnv({ SEED_ADMIN_PASSWORD: 'fake-other-seed-password-2' }),
        argv: [],
        output: captureOutput(),
        connect,
      });

      expect(exitCode).toBe(0);
      expect(await storedHashOf(ADMIN_EMAIL)).toBe(hashBefore);
    });

    it('leaves an existing account that is not a super admin unchanged and fails', async () => {
      await users.create({ email: ADMIN_EMAIL });
      const output = captureOutput();

      const exitCode = await runSeed({ env: seedEnv(), argv: [], output, connect });

      expect(exitCode).toBe(1);
      expect(await users.findByEmail(ADMIN_EMAIL)).toMatchObject({ platformRoles: [], mustChangePassword: false });
      expect(await storedHashOf(ADMIN_EMAIL)).toBeUndefined();
      expect(output.lines.error.join('\n')).toContain('not an active super admin');
    });
  });

  describe('production guard', () => {
    it.each([
      ['no key', {}, []],
      ['only the flag', {}, ['--allow-production']],
      ['only the variable', { CLI_ALLOW_PRODUCTION: 'true' }, []],
      ['the flag and a false variable', { CLI_ALLOW_PRODUCTION: 'false' }, ['--allow-production']],
    ])('refuses production with %s, before connecting and without writing', async (_case, extraEnv, argv) => {
      connect.mockClear();
      const output = captureOutput();

      const exitCode = await runSeed({ env: seedEnv({ NODE_ENV: 'production', ...extraEnv }), argv, output, connect });

      expect(exitCode).toBe(1);
      expect(connect).not.toHaveBeenCalled();
      expect(await countAll()).toEqual([0, 0, 0, 0]);
      expect(output.lines.error.join('\n')).toContain('NODE_ENV is production');
    });

    it('runs in production with both the flag and the variable', async () => {
      const exitCode = await runSeed({
        env: seedEnv({ NODE_ENV: 'production', CLI_ALLOW_PRODUCTION: 'true' }),
        argv: ['--allow-production'],
        output: captureOutput(),
        connect,
      });

      expect(exitCode).toBe(0);
      expect(await userModel.countDocuments().exec()).toBe(1);
    });
  });

  describe('invalid input', () => {
    it('rejects a password shorter than the policy without connecting or writing, and never prints it', async () => {
      connect.mockClear();
      const output = captureOutput();

      const exitCode = await runSeed({
        env: seedEnv({ SEED_ADMIN_PASSWORD: SHORT_PASSWORD }),
        argv: [],
        output,
        connect,
      });

      expect(exitCode).toBe(1);
      expect(connect).not.toHaveBeenCalled();
      expect(await countAll()).toEqual([0, 0, 0, 0]);
      expect(output.all()).toContain('SEED_ADMIN_PASSWORD (minLength)');
      expect(output.all()).not.toContain(SHORT_PASSWORD);
    });

    it('rejects a password equal to the email', async () => {
      const output = captureOutput();

      const exitCode = await runSeed({ env: seedEnv({ SEED_ADMIN_PASSWORD: ADMIN_EMAIL }), argv: [], output, connect });

      expect(exitCode).toBe(1);
      expect(output.all()).toContain('SEED_ADMIN_PASSWORD (differsFromEmail)');
      expect(await userModel.countDocuments().exec()).toBe(0);
    });

    it('refuses to run without the seed variables (no default credentials)', async () => {
      const output = captureOutput();

      const exitCode = await runSeed({
        env: seedEnv({ SEED_ADMIN_EMAIL: undefined, SEED_ADMIN_PASSWORD: '' }),
        argv: [],
        output,
        connect,
      });

      expect(exitCode).toBe(1);
      expect(output.all()).toContain('SEED_ADMIN_EMAIL');
      expect(output.all()).toContain('SEED_ADMIN_PASSWORD');
      expect(await userModel.countDocuments().exec()).toBe(0);
    });

    it('answers a usage error to an unknown argument, without echoing it', async () => {
      const output = captureOutput();

      const exitCode = await runSeed({ env: seedEnv(), argv: ['--password=fake-typed-secret'], output, connect });

      expect(exitCode).toBe(2);
      expect(output.all()).toContain('Usage:');
      expect(output.all()).not.toContain('fake-typed-secret');
      expect(await userModel.countDocuments().exec()).toBe(0);
    });

    it('refuses an invalid API environment before connecting', async () => {
      connect.mockClear();
      const output = captureOutput();

      const exitCode = await runSeed({ env: seedEnv({ JWT_ACCESS_SECRET: undefined }), argv: [], output, connect });

      expect(exitCode).toBe(1);
      expect(connect).not.toHaveBeenCalled();
      expect(output.all()).toContain('JWT_ACCESS_SECRET');
    });
  });

  it('reports a failure to connect as one line, without throwing', async () => {
    const output = captureOutput();

    const exitCode = await runSeed({
      env: seedEnv(),
      argv: [],
      output,
      connect: () => Promise.reject(new Error('fake connection failure')),
    });

    expect(exitCode).toBe(1);
    expect(output.lines.error).toEqual(['Seed failed: Error: fake connection failure']);
  });
});
