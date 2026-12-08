import { Module } from '@nestjs/common';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { TransactionRunner } from '../database/transaction-runner';
import { UsersModule } from '../users/users.module';
import { AccountService } from './account.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthTokensModule } from './auth-tokens.module';
import { CsrfGuard } from './csrf.guard';
import { MeController } from './me.controller';

/**
 * Session endpoints (`/api/auth/login`, `/refresh`, `/logout`) and "my account" (`/api/me`,
 * `/api/me/password`) on top of the token services.
 * Re-exports `AuthTokensModule`, so the session guard can verify access tokens through this module.
 * Needs `Clock` and `AppConfigService` (global) and the default Mongoose connection.
 */
@Module({
  imports: [AuthTokensModule, UsersModule, AuditLogModule],
  controllers: [AuthController, MeController],
  providers: [AuthService, AccountService, CsrfGuard, TransactionRunner],
  exports: [AuthTokensModule],
})
export class AuthModule {}
