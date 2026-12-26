import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Query, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../src/common/database/duplicate-key-error';
import { Clock } from '../../../src/common/time/clock';
import { ClockModule } from '../../../src/common/time/clock.module';
import { AppConfigModule } from '../../../src/core/config/config.module';
import { DatabaseModule } from '../../../src/core/database/database.module';
import { isLoginLocked } from '../../../src/core/users/login-lockout';
import { PasswordHasher } from '../../../src/core/users/password-hasher';
import { User, USER_DISPLAY_NAME_MAX_LENGTH } from '../../../src/core/users/schemas/user.schema';
import { UsersModule } from '../../../src/core/users/users.module';
import { UsersRepository } from '../../../src/core/users/users.repository';
import { UsersService } from '../../../src/core/users/users.service';
import type { LoginLockoutPolicy } from '../../../src/core/users/users.types';
import { buildUserInput } from '../../builders/user.builder';
import { FakeClock } from '../../helpers/fake-clock';

const MISSING_ID = new Types.ObjectId().toHexString();
const FAKE_HASH = '$argon2id$v=19$m=19456,t=2,p=1$fake-salt$fake-hash';
const POLICY: LoginLockoutPolicy = { maxAttempts: 5, lockoutMs: 15 * 60_000 };
const PUBLIC_KEYS = [
  'createdAt',
  'displayName',
  'email',
  'id',
  'mustChangePassword',
  'platformRoles',
  'status',
  'tokenVersion',
  'updatedAt',
];

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('UsersRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let userModel: Model<User>;
  let repository: UsersRepository;
  let clock: FakeClock;

  beforeAll(async () => {
    clock = new FakeClock();
    moduleRef = await Test.createTestingModule({ imports: [AppConfigModule, ClockModule, DatabaseModule, UsersModule] })
      .overrideProvider(Clock)
      .useValue(clock)
      .compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    userModel = moduleRef.get<Model<User>>(getModelToken(User.name));
    repository = moduleRef.get(UsersRepository);
    await userModel.syncIndexes();
  });

  beforeEach(async () => {
    await userModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  describe('create and read', () => {
    it('has a unique index on email', async () => {
      const indexes = await userModel.listIndexes();

      expect(indexes).toEqual(expect.arrayContaining([expect.objectContaining({ key: { email: 1 }, unique: true })]));
    });

    it('creates an account with the defaults and reads it back by id', async () => {
      const input = buildUserInput();

      const created = await repository.create(input);
      const found = await repository.findById(created.id);

      expect(found).toEqual(created);
      expect(created).toMatchObject({
        email: input.email,
        status: 'active',
        platformRoles: [],
        tokenVersion: 0,
        mustChangePassword: false,
      });
    });

    it('stores the email trimmed and lowercase and finds it in any case', async () => {
      const created = await repository.create(buildUserInput({ email: '  Fake.Mixed@Example.TEST ' }));

      const found = await repository.findByEmail(' FAKE.mixed@example.test');

      expect(created.email).toBe('fake.mixed@example.test');
      expect(found?.id).toBe(created.id);
    });

    it('rejects an email that differs only in case and spaces with a DuplicateKeyError on email', async () => {
      await repository.create(buildUserInput({ email: 'taken@example.test' }));

      const error = await errorOf(repository.create(buildUserInput({ email: ' TAKEN@Example.test ' })));

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['email'] });
    });

    it('answers 409 USER_EMAIL_TAKEN from the service for a duplicate email', async () => {
      const service = moduleRef.get(UsersService);
      await service.create(buildUserInput({ email: 'dup@example.test' }));

      const error = await errorOf(service.create(buildUserInput({ email: 'DUP@example.test ' })));

      expect(error).toMatchObject({ code: 'USER_EMAIL_TAKEN', status: 409 });
    });

    it('never returns the password hash or the lockout fields from findById and findByEmail', async () => {
      const created = await repository.create({ ...buildUserInput(), passwordHash: FAKE_HASH });

      const byId = await repository.findById(created.id);
      const byEmail = await repository.findByEmail(created.email);

      for (const record of [created, byId, byEmail]) {
        expect(Object.keys(record ?? {}).sort()).toEqual(PUBLIC_KEYS);
        expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
      }
    });

    it('returns the hash and the lockout state from findByEmailWithSecret', async () => {
      const created = await repository.create({ ...buildUserInput(), passwordHash: FAKE_HASH });

      const found = await repository.findByEmailWithSecret(created.email.toUpperCase());

      expect(found).toMatchObject({ id: created.id, passwordHash: FAKE_HASH, failedLoginCount: 0 });
      expect(found).not.toHaveProperty('lockedUntil');
    });

    it('omits passwordHash from findByEmailWithSecret for an invited account', async () => {
      const created = await repository.create(buildUserInput());

      expect(await repository.findByEmailWithSecret(created.email)).not.toHaveProperty('passwordHash');
    });

    it('returns the hash and the lockout state from findByIdWithSecret', async () => {
      const created = await repository.create({ ...buildUserInput(), passwordHash: FAKE_HASH });
      await repository.registerFailedLogin(created.id, clock.now(), POLICY);

      const found = await repository.findByIdWithSecret(created.id);

      expect(found).toMatchObject({ id: created.id, passwordHash: FAKE_HASH, failedLoginCount: 1 });
    });

    it('omits passwordHash from findByIdWithSecret for an invited account and answers null for a missing id', async () => {
      const created = await repository.create(buildUserInput());

      const invited = await repository.findByIdWithSecret(created.id);
      const missing = await repository.findByIdWithSecret(MISSING_ID);

      expect(invited).not.toHaveProperty('passwordHash');
      expect(missing).toBeNull();
    });

    it('stores the platform roles', async () => {
      const created = await repository.create(buildUserInput({ platformRoles: ['superAdmin'] }));

      expect(created.platformRoles).toEqual(['superAdmin']);
    });

    it('rejects an unknown platform role with a Mongoose ValidationError', async () => {
      const input = { ...buildUserInput(), platformRoles: ['fakeRole'] } as unknown as ReturnType<
        typeof buildUserInput
      >;

      const error = await errorOf(repository.create(input));

      expect(error).toMatchObject({ name: 'ValidationError' });
    });

    it('rejects a display name longer than the maximum', async () => {
      const input = buildUserInput({ displayName: 'x'.repeat(USER_DISPLAY_NAME_MAX_LENGTH + 1) });

      const error = await errorOf(repository.create(input));

      expect(error).toMatchObject({ name: 'ValidationError', errors: { displayName: { kind: 'maxLength' } } });
    });

    it('counts the display name in code points, so the maximum of emoji is stored and one more is not', async () => {
      const longest = '\u{1F600}'.repeat(USER_DISPLAY_NAME_MAX_LENGTH);

      const created = await repository.create(buildUserInput({ displayName: longest }));

      expect(created.displayName).toBe(longest);

      const error = await errorOf(repository.create(buildUserInput({ displayName: `${longest}\u{1F600}` })));

      expect(error).toMatchObject({ name: 'ValidationError', errors: { displayName: { kind: 'maxLength' } } });
    });

    it('returns null for a missing id or email', async () => {
      expect(await repository.findById(MISSING_ID)).toBeNull();
      expect(await repository.findByEmail('missing@example.test')).toBeNull();
      expect(await repository.findByEmailWithSecret('missing@example.test')).toBeNull();
    });
  });

  describe('findPage', () => {
    async function createEmails(...emails: string[]): Promise<void> {
      for (const email of emails) await repository.create(buildUserInput({ email }));
    }

    async function emailsOf(emailPrefix?: string, page = 1, limit = 20): Promise<string[]> {
      const { items } = await repository.findPage({ page, limit }, emailPrefix);
      return items.map((item) => item.email);
    }

    it('lists every account sorted by email, with the total, without secrets', async () => {
      await createEmails('carla@example.test', 'ana@example.test', 'bea@example.test');
      await userModel.updateOne({ email: 'bea@example.test' }, { $set: { passwordHash: FAKE_HASH } }).exec();

      const page = await repository.findPage({ page: 1, limit: 20 });

      expect(page.total).toBe(3);
      expect(page.items.map((item) => item.email)).toEqual([
        'ana@example.test',
        'bea@example.test',
        'carla@example.test',
      ]);
      for (const record of page.items) expect(Object.keys(record).sort()).toEqual(PUBLIC_KEYS);
    });

    it('keeps only the accounts whose email starts with the prefix, in any case and with spaces', async () => {
      await createEmails('ana@example.test', 'anabel@example.test', 'mariana@example.test', 'bea@example.test');

      const page = await repository.findPage({ page: 1, limit: 20 }, '  ANA ');

      expect(page.items.map((item) => item.email)).toEqual(['ana@example.test', 'anabel@example.test']);
      expect(page.total).toBe(2);
    });

    it('lists every account for an empty or blank prefix', async () => {
      await createEmails('ana@example.test', 'bea@example.test');

      expect(await emailsOf('')).toHaveLength(2);
      expect(await emailsOf('   ')).toHaveLength(2);
    });

    it.each(['.*', 'a+', '^', '(', '[a-z]', 'a|b', '\\'])(
      'matches %p literally, never as a pattern',
      async (prefix) => {
        await createEmails('ana@example.test', 'bea@example.test');

        expect(await emailsOf(prefix)).toEqual([]);
      },
    );

    it('finds an email that really starts with pattern characters', async () => {
      await createEmails('a+tag@example.test', 'aa@example.test', 'a.b@example.test', 'axb@example.test');

      expect(await emailsOf('a+')).toEqual(['a+tag@example.test']);
      expect(await emailsOf('a.')).toEqual(['a.b@example.test']);
    });

    it('looks the prefix up as a range of the email index, sorted by it: no collection scan, no in-memory sort', async () => {
      await createEmails('ana@example.test', 'bea@example.test');
      const spy = jest.spyOn(userModel, 'find');
      const sortSpy = jest.spyOn(Query.prototype, 'sort');

      await repository.findPage({ page: 1, limit: 20 }, ' A.+ ');
      const filter: unknown = spy.mock.calls[0]?.[0];
      const sort: unknown = sortSpy.mock.calls[0]?.[0];
      spy.mockRestore();
      sortSpy.mockRestore();
      const plan = JSON.stringify(
        await userModel
          .find({ email: /^a\.\+/ })
          .sort({ email: 1 })
          .explain('queryPlanner'),
      );

      expect(filter).toEqual({ email: /^a\.\+/ });
      // The plan above is of this same sort, so the repository never needs an in-memory SORT stage.
      expect(sort).toEqual({ email: 1 });
      expect(plan).toContain('"indexName":"email_1"');
      expect(plan).toContain('"[\\"a.+\\", \\"a.,\\")"');
      expect(plan).not.toContain('"COLLSCAN"');
      expect(plan).not.toContain('"stage":"SORT"');
    });

    it('pages in a stable order with no account twice or missing', async () => {
      await createEmails('e@example.test', 'c@example.test', 'a@example.test', 'd@example.test', 'b@example.test');

      const first = await repository.findPage({ page: 1, limit: 2 });
      const second = await emailsOf(undefined, 2, 2);
      const third = await emailsOf(undefined, 3, 2);

      expect(first.total).toBe(5);
      expect([...first.items.map((item) => item.email), ...second, ...third]).toEqual([
        'a@example.test',
        'b@example.test',
        'c@example.test',
        'd@example.test',
        'e@example.test',
      ]);
      expect(await emailsOf(undefined, 4, 2)).toEqual([]);
    });
  });

  describe('password and status', () => {
    it('sets the password, raises tokenVersion, clears mustChangePassword and the lockout', async () => {
      const created = await repository.create({ ...buildUserInput(), mustChangePassword: true });
      await repository.registerFailedLogin(created.id, clock.now(), { maxAttempts: 1, lockoutMs: 60_000 });

      const updated = await repository.setPassword(created.id, FAKE_HASH, created.tokenVersion);
      const secret = await repository.findByEmailWithSecret(created.email);

      expect(updated).toMatchObject({ tokenVersion: 1, mustChangePassword: false });
      expect(updated).not.toHaveProperty('passwordHash');
      expect(secret).toMatchObject({ passwordHash: FAKE_HASH, failedLoginCount: 0 });
      expect(secret).not.toHaveProperty('lockedUntil');
    });

    it('stores nothing and returns null when the token version is stale (a concurrent change won)', async () => {
      const created = await repository.create({
        ...buildUserInput(),
        passwordHash: FAKE_HASH,
        mustChangePassword: true,
      });
      await repository.setStatus(created.id, 'inactive');

      const updated = await repository.setPassword(created.id, 'fake-other-hash', created.tokenVersion);
      const secret = await repository.findByEmailWithSecret(created.email);

      expect(updated).toBeNull();
      expect(secret).toMatchObject({ passwordHash: FAKE_HASH, tokenVersion: 1, mustChangePassword: true });
    });

    it('lets only one of two changes with the same expected version win', async () => {
      const created = await repository.create(buildUserInput());

      const results = await Promise.all([
        repository.setPassword(created.id, 'fake-hash-a', created.tokenVersion),
        repository.setPassword(created.id, 'fake-hash-b', created.tokenVersion),
      ]);

      expect(results.filter((result) => result !== null)).toHaveLength(1);
      expect(await repository.findById(created.id)).toMatchObject({ tokenVersion: 1 });
    });

    it('stores an argon2id hash through the service', async () => {
      const service = moduleRef.get(UsersService);
      const created = await repository.create(buildUserInput());

      await service.changePassword(created.id, 'fake long enough password');

      const secret = await repository.findByEmailWithSecret(created.email);
      expect(secret?.passwordHash?.startsWith('$argon2id$')).toBe(true);
      expect(await moduleRef.get(PasswordHasher).verify(secret?.passwordHash ?? '', 'fake long enough password')).toBe(
        true,
      );
    });

    it('deactivates an account and raises tokenVersion', async () => {
      const created = await repository.create(buildUserInput());

      const updated = await repository.setStatus(created.id, 'inactive');

      expect(updated).toMatchObject({ status: 'inactive', tokenVersion: 1 });
    });

    it('reactivates an account without touching tokenVersion', async () => {
      const created = await repository.create(buildUserInput());
      await repository.setStatus(created.id, 'inactive');

      const updated = await repository.setStatus(created.id, 'active');

      expect(updated).toMatchObject({ status: 'active', tokenVersion: 1 });
    });

    it('returns null when updating a missing id', async () => {
      expect(await repository.setPassword(MISSING_ID, FAKE_HASH, 0)).toBeNull();
      expect(await repository.setStatus(MISSING_ID, 'inactive')).toBeNull();
      expect(await repository.registerFailedLogin(MISSING_ID, clock.now(), POLICY)).toBeNull();
      expect(await repository.resetFailedLogins(MISSING_ID)).toBe(false);
    });

    it('writes inside a transaction and discards the write on abort', async () => {
      const created = await repository.create(buildUserInput());
      const session = await connection.startSession();

      try {
        session.startTransaction();
        await repository.setStatus(created.id, 'inactive', session);
        await session.abortTransaction();
      } finally {
        await session.endSession();
      }

      expect(await repository.findById(created.id)).toMatchObject({ status: 'active', tokenVersion: 0 });
    });
  });

  describe('login lockout', () => {
    it('counts failed logins below the limit without locking', async () => {
      const created = await repository.create(buildUserInput());

      await repository.registerFailedLogin(created.id, clock.now(), POLICY);
      const state = await repository.registerFailedLogin(created.id, clock.now(), POLICY);

      expect(state).toEqual({ failedLoginCount: 2 });
    });

    it('locks for the lockout time when the limit is reached and resets the counter', async () => {
      const created = await repository.create(buildUserInput());

      for (let attempt = 1; attempt < POLICY.maxAttempts; attempt += 1) {
        await repository.registerFailedLogin(created.id, clock.now(), POLICY);
      }
      const state = await repository.registerFailedLogin(created.id, clock.now(), POLICY);

      expect(state).toEqual({ failedLoginCount: 0, lockedUntil: new Date(clock.now().getTime() + POLICY.lockoutMs) });
    });

    it('ends locked after many concurrent failures', async () => {
      const created = await repository.create(buildUserInput());

      await Promise.all(
        Array.from({ length: 8 }, () => repository.registerFailedLogin(created.id, clock.now(), POLICY)),
      );

      const secret = await repository.findByEmailWithSecret(created.email);
      expect(secret).toMatchObject({
        failedLoginCount: 0,
        lockedUntil: new Date(clock.now().getTime() + POLICY.lockoutMs),
      });
      expect(isLoginLocked(secret ?? { failedLoginCount: 0 }, clock.now())).toBe(true);
    });

    it('ignores failures during a lock and neither counts nor extends it', async () => {
      const created = await repository.create(buildUserInput());
      const locked = await repository.registerFailedLogin(created.id, clock.now(), { ...POLICY, maxAttempts: 1 });
      clock.advanceMs(60_000);

      const state = await repository.registerFailedLogin(created.id, clock.now(), POLICY);

      expect(state).toEqual(locked);
    });

    it('unlocks once the lockout time has passed and counts again from zero', async () => {
      const created = await repository.create(buildUserInput());
      const locked = await repository.registerFailedLogin(created.id, clock.now(), { ...POLICY, maxAttempts: 1 });
      clock.advanceMs(POLICY.lockoutMs);

      const state = await repository.registerFailedLogin(created.id, clock.now(), POLICY);

      expect(isLoginLocked(locked ?? { failedLoginCount: 0 }, clock.now())).toBe(false);
      expect(state?.failedLoginCount).toBe(1);
    });

    it('resets the counter and the lock', async () => {
      const created = await repository.create(buildUserInput());
      await repository.registerFailedLogin(created.id, clock.now(), { ...POLICY, maxAttempts: 1 });
      await repository.registerFailedLogin(created.id, clock.now(), POLICY);

      const reset = await repository.resetFailedLogins(created.id);

      const secret = await repository.findByEmailWithSecret(created.email);
      expect(reset).toBe(true);
      expect(secret).toMatchObject({ failedLoginCount: 0 });
      expect(secret).not.toHaveProperty('lockedUntil');
    });

    it('locks through the service with the configured policy and the injected clock', async () => {
      const service = moduleRef.get(UsersService);
      const created = await repository.create(buildUserInput());

      let state = await service.registerFailedLogin(created.id);
      for (let attempt = 1; attempt < 5; attempt += 1) state = await service.registerFailedLogin(created.id);

      expect(isLoginLocked(state, clock.now())).toBe(true);
    });
  });
});
