import { Module, ValidationPipe } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_PIPE } from '@nestjs/core';
import { ThrottlerGuard } from '@nestjs/throttler';
import { validationExceptionFactory } from './common/errors/validation-exception.factory';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter';
import { AppLoggerModule } from './common/logging/logger.module';
import { AppThrottlerModule } from './common/security/throttler.config';
import { ClockModule } from './common/time/clock.module';
import { AuditLogModule } from './core/audit-log/audit-log.module';
import { AuthModule } from './core/auth/auth.module';
import { AccessPolicyGuard } from './core/auth/guards/access-policy.guard';
import { SessionGuard } from './core/auth/guards/session.guard';
import { AppConfigModule } from './core/config/config.module';
import { importInNodeEnvs } from './core/config/import-in-node-envs';
import { DatabaseModule } from './core/database/database.module';
import { EXAMPLE_MODULE_NODE_ENVS } from './core/example/example.constants';
import { ExampleModule } from './core/example/example.module';
import { HealthModule } from './core/health/health.module';
import { OrganizationsModule } from './core/organizations/organizations.module';
import { UserAdministrationModule } from './core/users/user-administration.module';
import { UsersModule } from './core/users/users.module';
import { BaseballModule } from './modules/baseball.module';
import { ORGANIZATION_ROLES_OPTIONS } from './organization-roles';

@Module({
  imports: [
    AppConfigModule,
    AppLoggerModule,
    AppThrottlerModule,
    ClockModule,
    DatabaseModule,
    HealthModule,
    AuditLogModule,
    UsersModule,
    AuthModule,
    UserAdministrationModule,
    // Composition: the core treats organization roles as opaque strings; the app registers the
    // league roles here (outside core/, so it may import the baseball contracts; see organization-roles.ts).
    OrganizationsModule.forRoot(ORGANIZATION_ROLES_OPTIONS),
    // Reference module of the layered pattern: never served in production (allow-list of environments).
    importInNodeEnvs(ExampleModule, EXAMPLE_MODULE_NODE_ENVS),
    // Composition: the baseball domain (modules/), registered after the core it depends on.
    BaseballModule,
  ],
  providers: [
    // Registered as providers (not with useGlobal* in main.ts) so every app built from AppModule,
    // including the e2e tests, gets the same error handling, validation, rate limit and access control.
    { provide: APP_FILTER, useClass: AllExceptionsFilter },
    // Global guards run in this order: rate limit, then session (who), then access policy (may they).
    // Deny by default: a non-public route without an access policy never runs.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: SessionGuard },
    { provide: APP_GUARD, useClass: AccessPolicyGuard },
    {
      provide: APP_PIPE,
      useFactory: (): ValidationPipe =>
        new ValidationPipe({
          whitelist: true,
          forbidNonWhitelisted: true,
          transform: true,
          exceptionFactory: validationExceptionFactory,
        }),
    },
  ],
})
export class AppModule {}
