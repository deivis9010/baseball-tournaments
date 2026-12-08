import { Module } from '@nestjs/common';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { AuthModule } from '../auth/auth.module';
import { TransactionRunner } from '../database/transaction-runner';
import { UserAdministrationService } from './user-administration.service';
import { UsersController } from './users.controller';
import { UsersModule } from './users.module';

/**
 * Platform administration of accounts (`/api/users`, super admin only). A module of its own, apart
 * from `UsersModule`, because it needs the setup links and the session revocation of `AuthModule`,
 * which itself imports `UsersModule`. Needs `Clock` and `AppConfigService` (global).
 */
@Module({
  imports: [UsersModule, AuthModule, AuditLogModule],
  controllers: [UsersController],
  providers: [UserAdministrationService, TransactionRunner],
})
export class UserAdministrationModule {}
