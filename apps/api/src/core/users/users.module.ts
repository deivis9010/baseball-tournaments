import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { Argon2idPasswordHasher, PasswordHasher } from './password-hasher';
import { User, UserSchema } from './schemas/user.schema';
import { UsersRepository } from './users.repository';
import { UsersService } from './users.service';

/**
 * Accounts of the platform: schema, repository, service and the password hasher. No controller yet;
 * the auth and user administration endpoints import this module. Needs `Clock` and
 * `AppConfigService`, both global.
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: User.name, schema: UserSchema }])],
  providers: [UsersRepository, UsersService, { provide: PasswordHasher, useClass: Argon2idPasswordHasher }],
  exports: [UsersRepository, UsersService, PasswordHasher],
})
export class UsersModule {}
