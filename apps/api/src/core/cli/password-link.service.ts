import { USER_STATUSES } from '@baseball-tournaments/contracts/core';
import { Injectable } from '@nestjs/common';
import type { AuditContext } from '../audit-log/audit-actor';
import type { IssuedPasswordSetupLink } from '../auth/password-setup.types';
import { UserAdministrationService } from '../users/user-administration.service';
import { UsersRepository } from '../users/users.repository';

/** Links made from the command line are made by the system itself, not by a signed-in account. */
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };

/**
 * Password reset links from the command line: the way back in when no super admin can sign in
 * (OWASP A07). It reuses the platform administration's reset link (`createResetLink`): a `reset`
 * link through `PasswordSetupService`, the account's earlier unused links deleted, and
 * `user.passwordSetupLinkCreated` recorded in the same transaction, here with actor `system`.
 */
@Injectable()
export class PasswordLinkService {
  constructor(
    private readonly users: UsersRepository,
    private readonly administration: UserAdministrationService,
  ) {}

  /**
   * A reset link for the account with `email` (normalized), or `null` when there is no active account
   * with it: a link of an inactive account could never be used, so none is made.
   */
  async createResetLinkByEmail(email: string): Promise<IssuedPasswordSetupLink | null> {
    const user = await this.users.findByEmail(email);
    if (user?.status !== USER_STATUSES.ACTIVE) return null;
    return this.administration.createResetLink(user.id, SYSTEM_CONTEXT);
  }
}
