import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import type { Connection, Model } from 'mongoose';
import { ClockModule } from '../../../src/common/time/clock.module';
import type { AuditContext } from '../../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../../src/core/audit-log/schemas/audit-log.schema';
import { PasswordSetupToken } from '../../../src/core/auth/schemas/password-setup-token.schema';
import { RefreshToken } from '../../../src/core/auth/schemas/refresh-token.schema';
import { AppConfigModule } from '../../../src/core/config/config.module';
import { DatabaseModule } from '../../../src/core/database/database.module';
import { PlatformLock } from '../../../src/core/users/schemas/platform-lock.schema';
import { User } from '../../../src/core/users/schemas/user.schema';
import { UserAdministrationModule } from '../../../src/core/users/user-administration.module';
import { UserAdministrationService } from '../../../src/core/users/user-administration.service';
import { UsersRepository } from '../../../src/core/users/users.repository';
import type { UserRecord } from '../../../src/core/users/users.types';
import { buildUserInput } from '../../builders/user.builder';

/** Rounds of the concurrent case: the interleaving varies between runs, the result must not. */
const ROUNDS = 5;

function contextOf(actor: UserRecord): AuditContext {
  return { actor: { type: 'user', id: actor.id } };
}

describe('Last active super admin (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let userModel: Model<User>;
  let users: UsersRepository;
  let service: UserAdministrationService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, UserAdministrationModule],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    userModel = moduleRef.get<Model<User>>(getModelToken(User.name));
    users = moduleRef.get(UsersRepository);
    service = moduleRef.get(UserAdministrationService);
    // Collections exist before any transaction writes to them.
    await Promise.all(
      [User.name, PlatformLock.name, RefreshToken.name, PasswordSetupToken.name, AuditLog.name].map((name) =>
        moduleRef.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );
  });

  beforeEach(async () => {
    await userModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  const createSuperAdmin = (): Promise<UserRecord> =>
    users.create({ ...buildUserInput(), platformRoles: ['superAdmin'] });
  const countActiveSuperAdmins = (): Promise<number> =>
    userModel.countDocuments({ platformRoles: 'superAdmin', status: 'active' }).exec();

  it('refuses the only active super admin deactivating itself and leaves it active', async () => {
    const only = await createSuperAdmin();

    const error = await service.setStatus(only.id, 'inactive', contextOf(only)).catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: 'LAST_SUPER_ADMIN', status: 409 });
    expect(await countActiveSuperAdmins()).toBe(1);
  });

  it('never leaves zero active super admins when the only two deactivate each other at once', async () => {
    for (let round = 0; round < ROUNDS; round += 1) {
      await userModel.deleteMany({});
      const [first, second] = await Promise.all([createSuperAdmin(), createSuperAdmin()]);

      const results = await Promise.allSettled([
        service.setStatus(second.id, 'inactive', contextOf(first)),
        service.setStatus(first.id, 'inactive', contextOf(second)),
      ]);

      const rejected = results.flatMap((result) => (result.status === 'rejected' ? [result.reason as unknown] : []));
      expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(rejected[0]).toMatchObject({ code: 'LAST_SUPER_ADMIN', status: 409 });
      expect(await countActiveSuperAdmins()).toBe(1);
    }
  });

  it('lets two of three super admins be deactivated at once, leaving one', async () => {
    const [first, second, third] = await Promise.all([createSuperAdmin(), createSuperAdmin(), createSuperAdmin()]);

    const results = await Promise.allSettled([
      service.setStatus(first.id, 'inactive', contextOf(third)),
      service.setStatus(second.id, 'inactive', contextOf(third)),
    ]);

    expect(results.map((result) => result.status)).toEqual(['fulfilled', 'fulfilled']);
    expect(await countActiveSuperAdmins()).toBe(1);
  });
});
