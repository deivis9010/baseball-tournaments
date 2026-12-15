import { Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { OrganizationsService } from '../../core/organizations/organizations.service';

/**
 * The league a domain operation runs under. A league is an organization (ADR 0010), and a super
 * admin passes every organization policy even for an id that does not exist, so a domain service
 * calls `assertLeagueExists` before writing under an organization.
 *
 * Errors: missing organization → 404 ORGANIZATION_NOT_FOUND (core code).
 */
@Injectable()
export class LeagueContextService {
  constructor(private readonly organizations: OrganizationsService) {}

  /**
   * Resolves when the organization exists, whatever its status (an inactive league keeps its data).
   * Pass the transaction's `session` to read inside it.
   */
  async assertLeagueExists(organizationId: string, session?: ClientSession): Promise<void> {
    await this.organizations.findById(organizationId, session);
  }
}
