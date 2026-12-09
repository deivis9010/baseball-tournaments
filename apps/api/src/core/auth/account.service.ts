import { ERROR_CODES, type MeResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../common/time/clock';
import { type CoreAuditAction, CORE_AUDIT_ACTIONS } from '../audit-log/audit-actions';
import { AuditLogService } from '../audit-log/audit-log.service';
import { AUDIT_ACTOR_TYPES } from '../audit-log/audit-log.types';
import { TransactionRunner } from '../database/transaction-runner';
import { isLoginLocked } from '../users/login-lockout';
import { PasswordHasher } from '../users/password-hasher';
import { PASSWORD_CONSTRAINTS } from '../users/password-policy';
import { UsersRepository } from '../users/users.repository';
import {
  assertPasswordPolicy,
  newPasswordRejected,
  passwordChangeConflict,
  UsersService,
} from '../users/users.service';
import type { UserRecord, UserWithSecretRecord } from '../users/users.types';
import { AccessTokenService } from './access-token.service';
import type { AuthRequestContext, ChangePasswordInput, IssuedRefreshToken, SessionTokens } from './auth.types';
import type { AuthenticatedUser } from './authenticated-user';
import { toMeResponse } from './dto/me-response.dto';
import { RefreshTokenService } from './refresh-token.service';

/** `entityType` of the account audit entries: the account itself. */
export const ACCOUNT_ENTITY_TYPE = 'user';

/** `reason` codes of a failed password change (never what the user typed). */
export const PASSWORD_CHANGE_FAILURE_REASONS = {
  WRONG_PASSWORD: 'wrongPassword',
  NO_PASSWORD: 'noPassword',
  ATTEMPT_WHILE_LOCKED: 'attemptWhileLocked',
  LOCK_STARTED: 'lockStarted',
  CONCURRENT_CHANGE: 'concurrentChange',
} as const;

/**
 * What the password change transaction decided. A lost race is a value, not an exception: the
 * transaction commits having written nothing and the 409 is thrown only after it, so the retry logic
 * of `TransactionRunner` never mistakes it for a transient error.
 */
type PasswordChangeOutcome =
  | { readonly kind: 'changed'; readonly user: UserRecord; readonly refreshToken: IssuedRefreshToken }
  | { readonly kind: 'conflict' };

type PasswordChangeFailureReason =
  (typeof PASSWORD_CHANGE_FAILURE_REASONS)[keyof typeof PASSWORD_CHANGE_FAILURE_REASONS];

/**
 * "My account" (OWASP A07, A01, A09): what the signed-in account sees about itself and how it changes
 * its own password. It knows nothing about HTTP: the controller sets the refresh cookie.
 *
 * Password change. The current password is the same secret as the login's, so a wrong one counts
 * towards the same per-account lockout (atomic in the repository): a stolen access token cannot be
 * used to guess the password without limit. While the account is locked the current password is not
 * checked at all and the answer is the same 400 CURRENT_PASSWORD_INCORRECT (no oracle); the decoy
 * verification keeps the timing alike.
 *
 * On success, in one transaction: new hash (`tokenVersion` up, `mustChangePassword` and the lockout
 * cleared), every refresh token family of the account revoked, `user.passwordChanged` recorded and a
 * new family started. So every other session dies and only the caller keeps one.
 *
 * Optimistic concurrency: the hash is stored only while the account still has the `tokenVersion`
 * read at the start of the request. Two concurrent changes (or a deactivation in between) cannot both
 * win: the loser writes nothing, revokes nothing, starts no session and answers 409
 * PASSWORD_CHANGE_CONFLICT (recorded as `auth.passwordChange.failed`, `concurrentChange`).
 *
 * Audit: failures are `auth.passwordChange.failed` with a `reason` (365 days, like the login ones),
 * and a lock started here is `auth.login.locked` (it blocks the login). The actor is the account: the
 * request carried its valid access token. Never a password, an email or an IP.
 */
@Injectable()
export class AccountService {
  constructor(
    private readonly usersRepository: UsersRepository,
    private readonly usersService: UsersService,
    private readonly hasher: PasswordHasher,
    private readonly accessTokens: AccessTokenService,
    private readonly refreshTokens: RefreshTokenService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
    private readonly clock: Clock,
  ) {}

  /**
   * The account's public fields, with the memberships the session guard loaded on this request.
   *
   * @throws AppError 401 UNAUTHENTICATED when the account vanished after the guard checked it.
   */
  async getMe(user: AuthenticatedUser): Promise<MeResponse> {
    const record = await this.usersRepository.findById(user.id);
    if (record === null) throw unauthenticated();
    return toMeResponse(record, user.memberships);
  }

  /**
   * Replaces the password of `userId` and starts a new session for it.
   *
   * @throws AppError 400 VALIDATION_FAILED (`newPassword`: `differsFromEmail`, `differsFromCurrent`),
   * 400 CURRENT_PASSWORD_INCORRECT (wrong current password, locked account or no password), 401
   * UNAUTHENTICATED when the account vanished, 409 PASSWORD_CHANGE_CONFLICT when another change of
   * the account won the race.
   */
  async changePassword(
    userId: string,
    input: ChangePasswordInput,
    context: AuthRequestContext = {},
  ): Promise<SessionTokens> {
    const user = await this.usersRepository.findByIdWithSecret(userId);
    if (user === null) throw unauthenticated();
    // The policy does not depend on the current password, so checking it first reveals nothing and
    // spares a lockout count for a request that would fail anyway.
    assertPasswordPolicy(input.newPassword, user.email);
    await this.assertCurrentPassword(user, input.currentPassword, context);
    // Only a correct current password gets here, so a plain comparison is enough (no second hash).
    if (input.newPassword === input.currentPassword) {
      throw newPasswordRejected([PASSWORD_CONSTRAINTS.DIFFERS_FROM_CURRENT]);
    }
    // Hashed before the transaction: it is slow, and the transaction may run more than once.
    const passwordHash = await this.hasher.hash(input.newPassword);
    // `user.tokenVersion` is read once, here, and passed down: a retried transaction must still
    // compare against what this request saw, not against a fresh read that would hide the race.
    return this.replacePassword(user.id, user.tokenVersion, passwordHash, context);
  }

  private async assertCurrentPassword(
    user: UserWithSecretRecord,
    password: string,
    context: AuthRequestContext,
  ): Promise<void> {
    if (isLoginLocked(user, this.clock.now())) {
      await this.hasher.verifyDummy(password);
      await this.recordFailure(
        CORE_AUDIT_ACTIONS.AUTH_PASSWORD_CHANGE_FAILED,
        PASSWORD_CHANGE_FAILURE_REASONS.ATTEMPT_WHILE_LOCKED,
        user.id,
        context,
      );
      throw currentPasswordIncorrect();
    }
    if (user.passwordHash === undefined) {
      await this.hasher.verifyDummy(password);
      await this.recordFailure(
        CORE_AUDIT_ACTIONS.AUTH_PASSWORD_CHANGE_FAILED,
        PASSWORD_CHANGE_FAILURE_REASONS.NO_PASSWORD,
        user.id,
        context,
      );
      throw currentPasswordIncorrect();
    }
    if (!(await this.hasher.verify(user.passwordHash, password))) {
      await this.registerWrongPassword(user.id, context);
      throw currentPasswordIncorrect();
    }
  }

  private async registerWrongPassword(userId: string, context: AuthRequestContext): Promise<void> {
    const state = await this.usersService.registerFailedLogin(userId);
    await this.recordFailure(
      CORE_AUDIT_ACTIONS.AUTH_PASSWORD_CHANGE_FAILED,
      PASSWORD_CHANGE_FAILURE_REASONS.WRONG_PASSWORD,
      userId,
      context,
    );
    if (isLoginLocked(state, this.clock.now())) {
      await this.recordFailure(
        CORE_AUDIT_ACTIONS.AUTH_LOGIN_LOCKED,
        PASSWORD_CHANGE_FAILURE_REASONS.LOCK_STARTED,
        userId,
        context,
      );
    }
  }

  /**
   * The writes of a successful change, in one transaction (only database work inside, because it
   * may be retried); then signs the access token with the new `tokenVersion`. When the conditional
   * store matches nothing, the transaction stops there (nothing written) and the conflict is
   * recorded and thrown after it.
   */
  private async replacePassword(
    userId: string,
    expectedTokenVersion: number,
    passwordHash: string,
    context: AuthRequestContext,
  ): Promise<SessionTokens> {
    const outcome = await this.transactions.run(async (session): Promise<PasswordChangeOutcome> => {
      const updated = await this.usersRepository.setPassword(userId, passwordHash, expectedTokenVersion, session);
      if (updated === null) return { kind: 'conflict' };
      await this.refreshTokens.revokeAllOfUser(userId, session);
      await this.auditLog.record(
        {
          action: CORE_AUDIT_ACTIONS.USER_PASSWORD_CHANGED,
          actorType: AUDIT_ACTOR_TYPES.USER,
          actorId: userId,
          entityType: ACCOUNT_ENTITY_TYPE,
          entityId: userId,
          ...requestIdField(context),
        },
        session,
      );
      const refreshToken = await this.refreshTokens.issue(userId, session);
      return { kind: 'changed', user: updated, refreshToken };
    });
    if (outcome.kind === 'conflict') {
      await this.recordFailure(
        CORE_AUDIT_ACTIONS.AUTH_PASSWORD_CHANGE_FAILED,
        PASSWORD_CHANGE_FAILURE_REASONS.CONCURRENT_CHANGE,
        userId,
        context,
      );
      throw passwordChangeConflict();
    }
    const accessToken = await this.accessTokens.sign({ sub: outcome.user.id, tv: outcome.user.tokenVersion });
    return { accessToken, refreshToken: outcome.refreshToken };
  }

  private async recordFailure(
    action: CoreAuditAction,
    reason: PasswordChangeFailureReason,
    userId: string,
    context: AuthRequestContext,
  ): Promise<void> {
    await this.auditLog.record({
      action,
      actorType: AUDIT_ACTOR_TYPES.USER,
      actorId: userId,
      entityType: ACCOUNT_ENTITY_TYPE,
      entityId: userId,
      reason,
      ...requestIdField(context),
    });
  }
}

function requestIdField(context: AuthRequestContext): { readonly requestId?: string } {
  return context.requestId === undefined ? {} : { requestId: context.requestId };
}

function currentPasswordIncorrect(): AppError {
  return new AppError(ERROR_CODES.CURRENT_PASSWORD_INCORRECT, HttpStatus.BAD_REQUEST);
}

function unauthenticated(): AppError {
  return new AppError(ERROR_CODES.UNAUTHENTICATED, HttpStatus.UNAUTHORIZED);
}
