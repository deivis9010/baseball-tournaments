import { Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { TransactionRunner } from '../database/transaction-runner';
import { AccessTokenService } from './access-token.service';
import { RefreshTokenService } from './refresh-token.service';
import { RefreshTokensRepository } from './refresh-tokens.repository';
import { RefreshToken, RefreshTokenSchema } from './schemas/refresh-token.schema';

/**
 * The session tokens: the access JWT and the rotated refresh tokens. No controller; the auth
 * endpoints and the session guard import this module. Needs `Clock` and `AppConfigService` (global)
 * and the default Mongoose connection. The repository is not exported: other modules go through the
 * services, which add time, limits and the audit log.
 */
@Module({
  imports: [MongooseModule.forFeature([{ name: RefreshToken.name, schema: RefreshTokenSchema }]), AuditLogModule],
  providers: [AccessTokenService, RefreshTokenService, RefreshTokensRepository, TransactionRunner],
  exports: [AccessTokenService, RefreshTokenService],
})
export class AuthTokensModule {}
