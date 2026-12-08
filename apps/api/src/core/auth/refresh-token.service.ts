import { createHash, randomBytes } from 'node:crypto';
import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type ClientSession, Types } from 'mongoose';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../common/time/clock';
import { CORE_AUDIT_ACTIONS } from '../audit-log/audit-actions';
import { AuditLogService } from '../audit-log/audit-log.service';
import { AUDIT_ACTOR_TYPES } from '../audit-log/audit-log.types';
import { AppConfigService } from '../config/app-config.service';
import { TransactionRunner } from '../database/transaction-runner';
import type {
  IssuedRefreshToken,
  RefreshTokenContext,
  RefreshTokenFamilyRef,
  RefreshTokenRecord,
  RotatedRefreshToken,
  RotationAccountCheck,
} from './auth.types';
import { RefreshTokensRepository } from './refresh-tokens.repository';

/** Random bytes of a refresh token: 256 bits. */
export const REFRESH_TOKEN_BYTES = 32;
/**
 * How long after a rotation the old token may still arrive without counting as a reuse: two tabs
 * that refresh at the same time send the same token, and the loser must not kill the session.
 */
export const REFRESH_REUSE_GRACE_MS = 10_000;
/** `entityType` and `reason` of the audit entry written when a reuse is detected. */
export const REFRESH_TOKEN_FAMILY_ENTITY_TYPE = 'refreshTokenFamily';
export const REFRESH_REUSE_REASON = 'refreshReuse';

/** 32 bytes in base64url without padding: always 43 characters of that alphabet. */
const REFRESH_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;
/** An ObjectId string as the repositories return it; anything else would make Mongoose throw a CastError. */
const OBJECT_ID_PATTERN = /^[0-9a-f]{24}$/i;
const MS_PER_SECOND = 1_000;
const MS_PER_DAY = 86_400_000;

/** What a rotation transaction decided; the 401 is thrown only after the transaction committed. */
type RotationOutcome =
  | { readonly kind: 'rotated'; readonly result: RotatedRefreshToken }
  | { readonly kind: 'rejected' }
  | { readonly kind: 'reuseDetected' };

/**
 * Refresh tokens (OWASP A07): an opaque random value of 256 bits, sent to the browser once and stored
 * only as its SHA-256 hash. Each login starts a family; each refresh rotates the token inside the
 * family. Limits: idle (`refreshToken.idleDays` from issue or rotation) and absolute
 * (`refreshToken.maxDays` from the login), both from the config.
 *
 * Reuse detection: presenting a token that was already rotated means it was copied, so the whole
 * family is revoked and `auth.refresh.reuseDetected` is recorded, unless the rotation happened less
 * than `REFRESH_REUSE_GRACE_MS` ago (concurrent refreshes of the same session), which only fails.
 *
 * Every failure is the same 401 `UNAUTHENTICATED`: the caller never learns whether the token was
 * unknown, expired, revoked or reused. Checking that the account still exists and is active is the
 * caller's job.
 */
@Injectable()
export class RefreshTokenService {
  constructor(
    private readonly repository: RefreshTokensRepository,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
    private readonly clock: Clock,
    private readonly config: AppConfigService,
  ) {}

  /** Starts a new family (a login) for the account and returns its first token. */
  async issue(userId: string, session?: ClientSession): Promise<IssuedRefreshToken> {
    const now = this.clock.now();
    const familyExpiresAt = new Date(now.getTime() + this.config.refreshToken.maxDays * MS_PER_DAY);
    return this.store(userId, new Types.ObjectId().toHexString(), familyExpiresAt, now, session);
  }

  /**
   * Exchanges a usable token for a new one of the same family, in one transaction: the old token is
   * claimed atomically (so of two concurrent calls only one wins) and the new one inserted.
   *
   * `accountCheck`, when given, runs in that transaction between the claim and the insert; if it
   * answers `false`, the family is revoked instead (same transaction) and no new token exists.
   *
   * @throws AppError 401 UNAUTHENTICATED when the token is malformed, unknown, expired, revoked or
   * already rotated, or the account check fails. A reuse after the grace period first revokes the
   * family and records it. In both revoking cases the transaction commits before the error is thrown.
   */
  async rotate(
    token: string,
    context: RefreshTokenContext = {},
    accountCheck?: RotationAccountCheck,
  ): Promise<RotatedRefreshToken> {
    if (!REFRESH_TOKEN_PATTERN.test(token)) throw unauthenticated();
    const tokenHash = hashRefreshToken(token);
    // Read once, outside the transaction, so a retried transaction decides with the same time.
    const now = this.clock.now();
    const outcome = await this.transactions.run(async (session): Promise<RotationOutcome> =>
      this.rotateInTransaction(tokenHash, now, context, session, accountCheck),
    );
    if (outcome.kind !== 'rotated') throw unauthenticated();
    return outcome.result;
  }

  /**
   * Revokes every token of the family (logout). Returns how many tokens were revoked. A string that
   * is not an ObjectId matches no family, so it revokes nothing (0) instead of failing with a 500.
   */
  async revokeFamily(familyId: string, session?: ClientSession): Promise<number> {
    if (!OBJECT_ID_PATTERN.test(familyId)) return 0;
    return this.repository.revokeFamily(familyId, this.clock.now(), session);
  }

  /** Revokes every family of the account (password change or reset). Returns how many; 0 for a non-ObjectId. */
  async revokeAllOfUser(userId: string, session?: ClientSession): Promise<number> {
    if (!OBJECT_ID_PATTERN.test(userId)) return 0;
    return this.repository.revokeAllOfUser(userId, this.clock.now(), session);
  }

  /**
   * The family and account of a token, whatever its state, or `null` for a malformed or unknown one.
   * Logout uses it to revoke the family; an unknown token makes logout a no-op.
   */
  async findFamilyOf(token: string, session?: ClientSession): Promise<RefreshTokenFamilyRef | null> {
    if (!REFRESH_TOKEN_PATTERN.test(token)) return null;
    const found = await this.repository.findByHash(hashRefreshToken(token), session);
    return found === null ? null : { familyId: found.familyId, userId: found.userId };
  }

  private async rotateInTransaction(
    tokenHash: string,
    now: Date,
    context: RefreshTokenContext,
    session: ClientSession,
    accountCheck: RotationAccountCheck | undefined,
  ): Promise<RotationOutcome> {
    const claimed = await this.repository.claimForRotation(tokenHash, now, session);
    if (claimed !== null) {
      if (accountCheck !== undefined && !(await accountCheck(claimed.userId, session))) {
        await this.repository.revokeFamily(claimed.familyId, now, session);
        return { kind: 'rejected' };
      }
      const issued = await this.store(claimed.userId, claimed.familyId, claimed.familyExpiresAt, now, session);
      return { kind: 'rotated', result: { ...issued, userId: claimed.userId } };
    }
    const found = await this.repository.findByHash(tokenHash, session);
    if (found === null || !isReuseAfterGrace(found, now)) return { kind: 'rejected' };
    await this.repository.revokeFamily(found.familyId, now, session);
    await this.auditLog.record(
      {
        action: CORE_AUDIT_ACTIONS.AUTH_REFRESH_REUSE_DETECTED,
        actorType: AUDIT_ACTOR_TYPES.USER,
        actorId: found.userId,
        entityType: REFRESH_TOKEN_FAMILY_ENTITY_TYPE,
        entityId: found.familyId,
        reason: REFRESH_REUSE_REASON,
        ...(context.requestId === undefined ? {} : { requestId: context.requestId }),
      },
      session,
    );
    return { kind: 'reuseDetected' };
  }

  /** Creates a token of the family and stores its hash; the idle limit never passes the family's limit. */
  private async store(
    userId: string,
    familyId: string,
    familyExpiresAt: Date,
    now: Date,
    session: ClientSession | undefined,
  ): Promise<IssuedRefreshToken> {
    const token = randomBytes(REFRESH_TOKEN_BYTES).toString('base64url');
    const idleExpiresAt = now.getTime() + this.config.refreshToken.idleDays * MS_PER_DAY;
    const expiresAt = new Date(Math.min(idleExpiresAt, familyExpiresAt.getTime()));
    await this.repository.create(
      { userId, familyId, tokenHash: hashRefreshToken(token), expiresAt, familyExpiresAt },
      session,
    );
    const maxAgeSeconds = Math.max(0, Math.floor((expiresAt.getTime() - now.getTime()) / MS_PER_SECOND));
    return { token, familyId, expiresAt, maxAgeSeconds };
  }
}

/** SHA-256 of the token, hex: what the database stores and looks up. */
export function hashRefreshToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * True when a token that could not be claimed was presented again after its rotation and past the
 * grace period: a stolen copy. Revoked tokens are already dead, so they are not a new reuse.
 */
function isReuseAfterGrace(token: RefreshTokenRecord, now: Date): boolean {
  if (token.rotatedAt === undefined || token.revokedAt !== undefined) return false;
  return now.getTime() - token.rotatedAt.getTime() >= REFRESH_REUSE_GRACE_MS;
}

function unauthenticated(): AppError {
  return new AppError(ERROR_CODES.UNAUTHENTICATED, HttpStatus.UNAUTHORIZED);
}
