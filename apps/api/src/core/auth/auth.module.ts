import { Module } from '@nestjs/common';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { TransactionRunner } from '../database/transaction-runner';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { AuthTokensModule } from './auth-tokens.module';
import { CsrfGuard } from './csrf.guard';

/**
 * Session endpoints (`/api/auth/login`, `/refresh`, `/logout`) on top of the token services.
 * Re-exports `AuthTokensModule`, so the session guard can verify access tokens through this module.
 * Needs `Clock` and `AppConfigService` (global) and the default Mongoose connection.
 */
@Module({
  imports: [AuthTokensModule, UsersModule, AuditLogModule],
  controllers: [AuthController],
  providers: [AuthService, CsrfGuard, TransactionRunner],
  exports: [AuthTokensModule],
})
export class AuthModule {}
