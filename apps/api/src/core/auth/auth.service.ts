import { ERROR_CODES, USER_STATUSES } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../common/time/clock';
import { type CoreAuditAction, CORE_AUDIT_ACTIONS } from '../audit-log/audit-actions';
import { AuditLogService } from '../audit-log/audit-log.service';
import { AUDIT_ACTOR_TYPES } from '../audit-log/audit-log.types';
import { TransactionRunner } from '../database/transaction-runner';
import { isLoginLocked } from '../users/login-lockout';
import { PasswordHasher } from '../users/password-hasher';
import { UsersRepository } from '../users/users.repository';
import { UsersService } from '../users/users.service';
import type { UserRecord, UserWithSecretRecord } from '../users/users.types';
import { AccessTokenService } from './access-token.service';
import type { AuthRequestContext, LoginInput, SessionTokens } from './auth.types';
import { REFRESH_TOKEN_FAMILY_ENTITY_TYPE, RefreshTokenService } from './refresh-token.service';

/** `entityType` of the login audit entries: the account the attempt was about. */
export const LOGIN_ENTITY_TYPE = 'user';

/** `reason` codes of the failed and locked login entries (never what the user typed). */
export const LOGIN_FAILURE_REASONS = {
  UNKNOWN_ACCOUNT: 'unknownAccount',
  WRONG_PASSWORD: 'wrongPassword',
  NO_PASSWORD: 'noPassword',
  ACCOUNT_INACTIVE: 'accountInactive',
  LOCK_STARTED: 'lockStarted',
  ATTEMPT_WHILE_LOCKED: 'attemptWhileLocked',
} as const;

type LoginFailureReason = (typeof LOGIN_FAILURE_REASONS)[keyof typeof LOGIN_FAILURE_REASONS];

/**
 * Sign in, refresh and sign out (OWASP A07). It knows nothing about HTTP: the controller puts the
 * refresh token in the cookie and reads it back.
 *
 * Login answers every failure with the same 401 INVALID_CREDENTIALS and spends about the same time
 * on each (one argon2 verification, real or against the decoy hash), so neither the body nor the
 * timing tells an unknown email from a wrong password, an inactive, locked or password-less account.
 * Wrong passwords count towards the per-account lockout (atomic in the repository); during a lock
 * the password is not checked at all.
 *
 * Audit (`auth.*`, kept 365 days). A failed attempt is `actorType: 'anonymous'`: whoever typed it
 * has not proved to be the account holder. When the account exists it goes in `entityType: 'user'`
 * + `entityId`; for an unknown email the entry has no `entityId`, so it identifies nobody (it still
 * shows the volume of attempts). The typed email and password are never recorded.
 */
@Injectable()
export class AuthService {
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

  /** @throws AppError 401 INVALID_CREDENTIALS for any failure, whatever its cause. */
  async login(input: LoginInput, context: AuthRequestContext = {}): Promise<SessionTokens> {
    const user = await this.usersRepository.findByEmailWithSecret(input.email);
    if (user === null) {
      await this.hasher.verifyDummy(input.password);
      await this.recordLoginFailure(
        CORE_AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        LOGIN_FAILURE_REASONS.UNKNOWN_ACCOUNT,
        context,
      );
      throw invalidCredentials();
    }
    if (isLoginLocked(user, this.clock.now())) {
      await this.hasher.verifyDummy(input.password);
      await this.recordLoginFailure(
        CORE_AUDIT_ACTIONS.AUTH_LOGIN_LOCKED,
        LOGIN_FAILURE_REASONS.ATTEMPT_WHILE_LOCKED,
        context,
        user.id,
      );
      throw invalidCredentials();
    }
    await this.assertPasswordAndStatus(user, input.password, context);
    return this.startSession(user, context);
  }

  /**
   * Rotates the refresh token and signs a new access token with the account's current
   * `tokenVersion`. The account is read inside the rotation transaction: a missing or inactive one
   * revokes the family in that same transaction, so no new token is ever stored for it.
   *
   * @throws AppError 401 UNAUTHENTICATED for a missing or unusable token or account.
   */
  async refresh(token: string | undefined, context: AuthRequestContext = {}): Promise<SessionTokens> {
    if (token === undefined) throw unauthenticated();
    let user: UserRecord | null = null;
    const rotated = await this.refreshTokens.rotate(token, context, async (userId, session) => {
      // Reassigned on a transaction retry, so it always holds the read of the committed attempt.
      user = await this.usersRepository.findById(userId, session);
      return user?.status === USER_STATUSES.ACTIVE;
    });
    const holder = activeHolder(user);
    const accessToken = await this.accessTokens.sign({ sub: holder.id, tv: holder.tokenVersion });
    return { accessToken, refreshToken: rotated };
  }

  /**
   * Revokes the token's family and records `auth.logout`, in one transaction. Idempotent: a missing,
   * unknown or already revoked token changes nothing and records nothing.
   */
  async logout(token: string | undefined, context: AuthRequestContext = {}): Promise<void> {
    if (token === undefined) return;
    const family = await this.refreshTokens.findFamilyOf(token);
    if (family === null) return;
    await this.transactions.run(async (session) => {
      const revoked = await this.refreshTokens.revokeFamily(family.familyId, session);
      if (revoked === 0) return;
      await this.auditLog.record(
        {
          action: CORE_AUDIT_ACTIONS.AUTH_LOGOUT,
          actorType: AUDIT_ACTOR_TYPES.USER,
          actorId: family.userId,
          entityType: REFRESH_TOKEN_FAMILY_ENTITY_TYPE,
          entityId: family.familyId,
          ...requestIdField(context),
        },
        session,
      );
    });
  }

  /**
   * Checks the password (or spends the same time on the decoy when there is none) and the status.
   * Only a wrong password of an active account counts towards the lockout.
   */
  private async assertPasswordAndStatus(
    user: UserWithSecretRecord,
    password: string,
    context: AuthRequestContext,
  ): Promise<void> {
    if (user.passwordHash === undefined) {
      await this.hasher.verifyDummy(password);
      await this.recordLoginFailure(
        CORE_AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        LOGIN_FAILURE_REASONS.NO_PASSWORD,
        context,
        user.id,
      );
      throw invalidCredentials();
    }
    const matches = await this.hasher.verify(user.passwordHash, password);
    if (user.status !== USER_STATUSES.ACTIVE) {
      await this.recordLoginFailure(
        CORE_AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
        LOGIN_FAILURE_REASONS.ACCOUNT_INACTIVE,
        context,
        user.id,
      );
      throw invalidCredentials();
    }
    if (!matches) {
      await this.registerWrongPassword(user.id, context);
      throw invalidCredentials();
    }
  }

  private async registerWrongPassword(userId: string, context: AuthRequestContext): Promise<void> {
    const state = await this.usersService.registerFailedLogin(userId);
    await this.recordLoginFailure(
      CORE_AUDIT_ACTIONS.AUTH_LOGIN_FAILED,
      LOGIN_FAILURE_REASONS.WRONG_PASSWORD,
      context,
      userId,
    );
    if (isLoginLocked(state, this.clock.now())) {
      await this.recordLoginFailure(
        CORE_AUDIT_ACTIONS.AUTH_LOGIN_LOCKED,
        LOGIN_FAILURE_REASONS.LOCK_STARTED,
        context,
        userId,
      );
    }
  }

  /**
   * Resets the lockout, starts a refresh token family and records the login, in one transaction;
   * then signs the access token (no side effects, so outside the transaction).
   */
  private async startSession(user: UserRecord, context: AuthRequestContext): Promise<SessionTokens> {
    const refreshToken = await this.transactions.run(async (session) => {
      await this.usersRepository.resetFailedLogins(user.id, session);
      const issued = await this.refreshTokens.issue(user.id, session);
      await this.auditLog.record(
        {
          action: CORE_AUDIT_ACTIONS.AUTH_LOGIN_SUCCEEDED,
          actorType: AUDIT_ACTOR_TYPES.USER,
          actorId: user.id,
          entityType: LOGIN_ENTITY_TYPE,
          entityId: user.id,
          ...requestIdField(context),
        },
        session,
      );
      return issued;
    });
    const accessToken = await this.accessTokens.sign({ sub: user.id, tv: user.tokenVersion });
    return { accessToken, refreshToken };
  }

  /** An anonymous entry about the account `userId`, or about nobody when the email is unknown. */
  private async recordLoginFailure(
    action: CoreAuditAction,
    reason: LoginFailureReason,
    context: AuthRequestContext,
    userId?: string,
  ): Promise<void> {
    await this.auditLog.record({
      action,
      actorType: AUDIT_ACTOR_TYPES.ANONYMOUS,
      entityType: LOGIN_ENTITY_TYPE,
      ...(userId === undefined ? {} : { entityId: userId }),
      reason,
      ...requestIdField(context),
    });
  }
}

/**
 * The account the rotation approved. `rotate` only resolves after the check said yes, so a missing
 * one here is a bug; fail closed with 401 rather than sign a token.
 */
function activeHolder(user: UserRecord | null): UserRecord {
  if (user?.status !== USER_STATUSES.ACTIVE) throw unauthenticated();
  return user;
}

function requestIdField(context: AuthRequestContext): { readonly requestId?: string } {
  return context.requestId === undefined ? {} : { requestId: context.requestId };
}

function invalidCredentials(): AppError {
  return new AppError(ERROR_CODES.INVALID_CREDENTIALS, HttpStatus.UNAUTHORIZED);
}

function unauthenticated(): AppError {
  return new AppError(ERROR_CODES.UNAUTHENTICATED, HttpStatus.UNAUTHORIZED);
}
