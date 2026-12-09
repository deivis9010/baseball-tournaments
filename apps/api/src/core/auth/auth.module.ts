import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { TransactionRunner } from '../database/transaction-runner';
import { UsersModule } from '../users/users.module';
import { AccountService } from './account.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthTokensModule } from './auth-tokens.module';
import { CsrfGuard } from './csrf.guard';
import { MeController } from './me.controller';
import { PasswordSetupController } from './password-setup.controller';
import { PasswordSetupService } from './password-setup.service';
import { PasswordSetupTokensRepository } from './password-setup-tokens.repository';
import { PasswordSetupToken, PasswordSetupTokenSchema } from './schemas/password-setup-token.schema';

/**
 * Session endpoints (`/api/auth/login`, `/refresh`, `/logout`), "my account" (`/api/me`,
 * `/api/me/password`) and the password setup links (`/api/auth/password-reset`) on top of the token
 * services.
 * Re-exports `AuthTokensModule`, so the session guard can verify access tokens through this module,
 * and exports `PasswordSetupService`, so the user administration can issue links.
 * Needs `Clock` and `AppConfigService` (global) and the default Mongoose connection.
 */
@Module({
  imports: [
    MongooseModule.forFeature([{ name: PasswordSetupToken.name, schema: PasswordSetupTokenSchema }]),
    AuthTokensModule,
    UsersModule,
    AuditLogModule,
  ],
  controllers: [AuthController, MeController, PasswordSetupController],
  providers: [
    AuthService,
    AccountService,
    PasswordSetupService,
    PasswordSetupTokensRepository,
    CsrfGuard,
    TransactionRunner,
  ],
  exports: [AuthTokensModule, PasswordSetupService],
})
export class AuthModule {}
