import { createHash, randomBytes } from 'node:crypto';
import { ERROR_CODES, USER_STATUSES } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../common/time/clock';
import { CORE_AUDIT_ACTIONS } from '../audit-log/audit-actions';
import { AuditLogService } from '../audit-log/audit-log.service';
import { AUDIT_ACTOR_TYPES } from '../audit-log/audit-log.types';
import { TransactionRunner } from '../database/transaction-runner';
import { PasswordHasher } from '../users/password-hasher';
import { UsersRepository } from '../users/users.repository';
import { assertPasswordPolicy, passwordChangeConflict } from '../users/users.service';
import type { AuthRequestContext } from './auth.types';
import { PasswordSetupTokensRepository } from './password-setup-tokens.repository';
import type { IssuedPasswordSetupLink, PasswordResetInput, PasswordSetupPurpose } from './password-setup.types';
import { RefreshTokenService } from './refresh-token.service';

/** Random bytes of a setup token: 256 bits, like the refresh tokens. */
export const PASSWORD_SETUP_TOKEN_BYTES = 32;
/**
 * How long a setup link works: 24 hours. A constant, not configuration: it is a security property of
 * the link, the same in every environment.
 */
export const PASSWORD_SETUP_LINK_TTL_MS = 24 * 60 * 60 * 1_000;
/** `entityType` of the password reset audit entries: the account whose password is set. */
export const PASSWORD_RESET_ENTITY_TYPE = 'user';

/** `reason` codes of a rejected password reset (never the token or what the user typed). */
export const PASSWORD_RESET_FAILURE_REASONS = {
  UNKNOWN_TOKEN: 'unknownToken',
  USED_TOKEN: 'usedToken',
  EXPIRED_TOKEN: 'expiredToken',
  INACTIVE_ACCOUNT: 'inactiveAccount',
  /** Another request consumed the same link first. */
  CONCURRENT_USE: 'concurrentUse',
  /** The account's password or status changed while the request was running. */
  CONCURRENT_CHANGE: 'concurrentChange',
} as const;

type PasswordResetFailureReason = (typeof PASSWORD_RESET_FAILURE_REASONS)[keyof typeof PASSWORD_RESET_FAILURE_REASONS];

/** 32 bytes in base64url without padding: always 43 characters of that alphabet. */
const PASSWORD_SETUP_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * What the reset transaction decided when it did not throw. A link consumed by someone else is a
 * value: nothing was written, so the transaction commits empty and the 400 is thrown after it.
 */
type PasswordResetOutcome = { readonly kind: 'reset' } | { readonly kind: 'tokenUnusable' };

/**
 * Thrown inside the reset transaction when the account changed after it was read, so the transaction
 * aborts and the link consumed in it stays usable. Caught right after the transaction.
 */
class AccountChangedDuringReset extends Error {
  override readonly name = 'AccountChangedDuringReset';

  constructor() {
    super('The account changed during the password reset');
    Object.setPrototypeOf(this, new.target.prototype);
  }
}

/**
 * One-use password setup links (OWASP A07, A04): an invitation for a new account or a reset made by a
 * super admin. The token is 256 random bits, returned once and stored only as its SHA-256 hash; it
 * works for `PASSWORD_SETUP_LINK_TTL_MS`. A new link of an account deletes its unused ones, so only the
 * latest works.
 *
 * Password reset, in this order:
 * 1. the link must exist, be unused and unexpired, and its account active; every failure is the same
 *    400 PASSWORD_SETUP_TOKEN_INVALID (recorded as `auth.passwordReset.failed` with a `reason`), so the
 *    caller never learns which check failed;
 * 2. the new password must follow the policy (400 VALIDATION_FAILED on `newPassword`, link untouched);
 * 3. one transaction consumes the link with a conditional update (`usedAt: null`, not expired: of two
 *    concurrent requests only one wins), stores the hash conditioned on the `tokenVersion` read in step
 *    1 (`tokenVersion` up, `mustChangePassword` and the lockout cleared), deletes the account's other
 *    unused links, revokes every refresh token family and records `user.passwordReset`.
 *
 * No session is started: the account signs in with its new password.
 */
@Injectable()
export class PasswordSetupService {
  constructor(
    private readonly tokens: PasswordSetupTokensRepository,
    private readonly users: UsersRepository,
    private readonly hasher: PasswordHasher,
    private readonly refreshTokens: RefreshTokenService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
    private readonly clock: Clock,
  ) {}

  /**
   * Makes a link for `userId` and stores its hash. Pass the caller's `session` to make it in the
   * caller's transaction; the token is random on each call, so a retried transaction returns the
   * token it stored. Deleting the older links is the caller's choice (`deleteUnusedOfUser`).
   */
  async issue(
    userId: string,
    purpose: PasswordSetupPurpose,
    session?: ClientSession,
  ): Promise<IssuedPasswordSetupLink> {
    const token = randomBytes(PASSWORD_SETUP_TOKEN_BYTES).toString('base64url');
    const expiresAt = new Date(this.clock.now().getTime() + PASSWORD_SETUP_LINK_TTL_MS);
    await this.tokens.create({ userId, purpose, tokenHash: hashPasswordSetupToken(token), expiresAt }, session);
    return { token, expiresAt };
  }

  /** Deletes the account's unused links, so none of them works any more. Returns how many. */
  deleteUnusedOfUser(userId: string, session?: ClientSession): Promise<number> {
    return this.tokens.deleteUnusedOfUser(userId, session);
  }

  /**
   * Sets the password of the link's account and consumes the link (see the class comment).
   *
   * @throws AppError 400 PASSWORD_SETUP_TOKEN_INVALID (malformed, unknown, used or expired link,
   * inactive account, or a concurrent request used it first), 400 VALIDATION_FAILED (`newPassword`:
   * `differsFromEmail`), 409 PASSWORD_CHANGE_CONFLICT when the account's password or status changed
   * meanwhile (the link still works).
   */
  async resetPassword(input: PasswordResetInput, context: AuthRequestContext = {}): Promise<void> {
    // Read once, outside the transaction, so a retried transaction decides with the same time.
    const now = this.clock.now();
    if (!PASSWORD_SETUP_TOKEN_PATTERN.test(input.token)) {
      return this.reject(PASSWORD_RESET_FAILURE_REASONS.UNKNOWN_TOKEN, undefined, context);
    }
    const tokenHash = hashPasswordSetupToken(input.token);
    const link = await this.tokens.findByHash(tokenHash);
    if (link === null) return this.reject(PASSWORD_RESET_FAILURE_REASONS.UNKNOWN_TOKEN, undefined, context);
    if (link.usedAt !== undefined) return this.reject(PASSWORD_RESET_FAILURE_REASONS.USED_TOKEN, link.userId, context);
    if (link.expiresAt.getTime() <= now.getTime()) {
      return this.reject(PASSWORD_RESET_FAILURE_REASONS.EXPIRED_TOKEN, link.userId, context);
    }
    const user = await this.users.findById(link.userId);
    if (user?.status !== USER_STATUSES.ACTIVE) {
      return this.reject(PASSWORD_RESET_FAILURE_REASONS.INACTIVE_ACCOUNT, link.userId, context);
    }
    assertPasswordPolicy(input.newPassword, user.email);
    // Hashed before the transaction: it is slow, and the transaction may run more than once.
    const passwordHash = await this.hasher.hash(input.newPassword);

    let outcome: PasswordResetOutcome;
    try {
      outcome = await this.transactions.run(async (session): Promise<PasswordResetOutcome> => {
        const consumed = await this.tokens.consume(tokenHash, now, session);
        if (consumed === null) return { kind: 'tokenUnusable' };
        // `user.tokenVersion` was read once, above: a retry must compare against what this request saw.
        const updated = await this.users.setPassword(user.id, passwordHash, user.tokenVersion, session);
        if (updated === null) throw new AccountChangedDuringReset();
        await this.tokens.deleteUnusedOfUser(user.id, session);
        await this.refreshTokens.revokeAllOfUser(user.id, session);
        await this.auditLog.record(
          {
            action: CORE_AUDIT_ACTIONS.USER_PASSWORD_RESET,
            actorType: AUDIT_ACTOR_TYPES.USER,
            actorId: user.id,
            entityType: PASSWORD_RESET_ENTITY_TYPE,
            entityId: user.id,
            reason: consumed.purpose,
            ...requestIdField(context),
          },
          session,
        );
        return { kind: 'reset' };
      });
    } catch (error) {
      if (!(error instanceof AccountChangedDuringReset)) throw error;
      await this.recordFailure(PASSWORD_RESET_FAILURE_REASONS.CONCURRENT_CHANGE, user.id, context);
      throw passwordChangeConflict();
    }
    if (outcome.kind === 'tokenUnusable') {
      return this.reject(PASSWORD_RESET_FAILURE_REASONS.CONCURRENT_USE, user.id, context);
    }
  }

  /** Records the failure and throws the one answer every failure gets. */
  private async reject(
    reason: PasswordResetFailureReason,
    userId: string | undefined,
    context: AuthRequestContext,
  ): Promise<never> {
    await this.recordFailure(reason, userId, context);
    throw new AppError(ERROR_CODES.PASSWORD_SETUP_TOKEN_INVALID, HttpStatus.BAD_REQUEST);
  }

  /**
   * `auth.passwordReset.failed` (365 days). The actor is anonymous: the caller has not proved who it
   * is. The account goes in `entityId` when the link points to one.
   */
  private async recordFailure(
    reason: PasswordResetFailureReason,
    userId: string | undefined,
    context: AuthRequestContext,
  ): Promise<void> {
    await this.auditLog.record({
      action: CORE_AUDIT_ACTIONS.AUTH_PASSWORD_RESET_FAILED,
      actorType: AUDIT_ACTOR_TYPES.ANONYMOUS,
      entityType: PASSWORD_RESET_ENTITY_TYPE,
      ...(userId === undefined ? {} : { entityId: userId }),
      reason,
      ...requestIdField(context),
    });
  }
}

/** SHA-256 of the token, hex: what the database stores and looks up. */
export function hashPasswordSetupToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

function requestIdField(context: AuthRequestContext): { readonly requestId?: string } {
  return context.requestId === undefined ? {} : { requestId: context.requestId };
}
