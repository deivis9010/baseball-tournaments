import { type DynamicModule, Module } from '@nestjs/common';
import { ClockModule } from '../../common/time/clock.module';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { AppConfigModule } from '../config/config.module';
import { DatabaseModule } from '../database/database.module';
import { OrganizationsModule } from '../organizations/organizations.module';
import type { OrganizationRolesOptions } from '../organizations/organizations.types';
import { TransactionRunner } from '../database/transaction-runner';
import { UserAdministrationModule } from '../users/user-administration.module';
import { UsersModule } from '../users/users.module';
import { PasswordLinkService } from './password-link.service';
import { SeedService } from './seed.service';

/** What the composition root passes to `CliModule.forRoot`. */
export interface CliModuleOptions {
  /** The same roles the app registers (`OrganizationsModule.forRoot`); the core never knows them. */
  readonly organizationRoles: OrganizationRolesOptions;
}

/**
 * Root module of the command-line tools (`seed`, `password-link`), built with
 * `NestFactory.createApplicationContext`: the real config, database, accounts, organizations, audit
 * log and password setup links, and no HTTP server, guards, rate limit or request logger.
 */
@Module({})
export class CliModule {
  static forRoot(options: CliModuleOptions): DynamicModule {
    return {
      module: CliModule,
      imports: [
        AppConfigModule,
        ClockModule,
        DatabaseModule,
        AuditLogModule,
        UsersModule,
        UserAdministrationModule,
        OrganizationsModule.forRoot(options.organizationRoles),
      ],
      providers: [SeedService, PasswordLinkService, TransactionRunner],
      exports: [SeedService, PasswordLinkService],
    };
  }
}
