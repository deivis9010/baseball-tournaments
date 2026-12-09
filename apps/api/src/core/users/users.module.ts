import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Argon2idPasswordHasher, PasswordHasher } from './password-hasher';
import { PlatformLocksRepository } from './platform-locks.repository';
import { PlatformLock, PlatformLockSchema } from './schemas/platform-lock.schema';
import { User, UserSchema } from './schemas/user.schema';
import { UsersRepository } from './users.repository';
import { UsersService } from './users.service';

/**
 * Accounts of the platform: schema, repository, service, the password hasher and the platform locks
 * (`platformLocks`, invariants across accounts). No controller here;
 * the auth and user administration endpoints import this module. Needs `Clock` and
 * `AppConfigService`, both global.
 */
@Module({
  imports: [
    MongooseModule.forFeature([
      { name: User.name, schema: UserSchema },
      { name: PlatformLock.name, schema: PlatformLockSchema },
    ]),
  ],
  providers: [
    UsersRepository,
    UsersService,
    PlatformLocksRepository,
    { provide: PasswordHasher, useClass: Argon2idPasswordHasher },
  ],
  exports: [UsersRepository, UsersService, PlatformLocksRepository, PasswordHasher],
})
export class UsersModule {}
