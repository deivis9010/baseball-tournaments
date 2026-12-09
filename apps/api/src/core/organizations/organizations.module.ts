import { type DynamicModule, Module } from '@nestjs/common';
import { MongooseModule } from '@nestjs/mongoose';
import { AuditLogModule } from '../audit-log/audit-log.module';
import { TransactionRunner } from '../database/transaction-runner';
import { UsersModule } from '../users/users.module';
import { MembershipsRepository } from './memberships.repository';
import { OrganizationRoles } from './organization-roles';
import { OrganizationsController } from './organizations.controller';
import { OrganizationsRepository } from './organizations.repository';
import { OrganizationsService } from './organizations.service';
import type { OrganizationRolesOptions } from './organizations.types';
import { Membership, MembershipSchema } from './schemas/membership.schema';
import { Organization, OrganizationSchema } from './schemas/organization.schema';

/**
 * Organizations and memberships of the platform, with their endpoints (`OrganizationsController`:
 * platform administration by a super admin, and the member list for organization admins). Needs `Clock` and `AppConfigService` (global) and the default Mongoose connection.
 *
 * The core does not know which roles exist: the composition root (`app.module.ts`) registers them
 * with `forRoot({ roles, adminRoles })`. An invalid configuration (no roles, a malformed or repeated
 * role, an admin role that is not a role) stops the app while it starts.
 *
 * Global, so the guards and the domain modules can inject `OrganizationsService` and
 * `OrganizationRoles` without importing a module that needs the roles again.
 */
@Module({})
export class OrganizationsModule {
  static forRoot(options: OrganizationRolesOptions): DynamicModule {
    return {
      module: OrganizationsModule,
      global: true,
      imports: [
        MongooseModule.forFeature([
          { name: Organization.name, schema: OrganizationSchema },
          { name: Membership.name, schema: MembershipSchema },
        ]),
        AuditLogModule,
        UsersModule,
      ],
      controllers: [OrganizationsController],
      providers: [
        OrganizationsRepository,
        MembershipsRepository,
        OrganizationsService,
        TransactionRunner,
        { provide: OrganizationRoles, useFactory: (): OrganizationRoles => new OrganizationRoles(options) },
      ],
      exports: [OrganizationsService, OrganizationRoles],
    };
  }
}
