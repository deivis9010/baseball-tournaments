import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { AppError } from '../../common/errors/app-error';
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

  /**
   * The canonical id (lowercase hex) of the organization, or `null` when it does not exist. For a read
   * that answers "not found" like the other reads instead of `ORGANIZATION_NOT_FOUND`.
   */
  async findLeagueId(organizationId: string, session?: ClientSession): Promise<string | null> {
    try {
      return (await this.organizations.findById(organizationId, session)).id;
    } catch (error: unknown) {
      if (error instanceof AppError && error.code === ERROR_CODES.ORGANIZATION_NOT_FOUND) return null;
      throw error;
    }
  }
}
