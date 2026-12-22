import {
  CURP_NOTICE_VERSION,
  isCurpOfMinor,
  isValidCurp,
  leagueToday,
  maskCurp,
  normalizeCurp,
} from '@baseball-tournaments/contracts/baseball';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../../common/database/duplicate-key-error';
import { AppError } from '../../../common/errors/app-error';
import { Clock } from '../../../common/time/clock';
import { type AuditContext, auditContextFields } from '../../../core/audit-log/audit-actor';
import { AuditLogService } from '../../../core/audit-log/audit-log.service';
import { FieldEncryptionService } from '../../../core/crypto/field-encryption.service';
import { TransactionRunner } from '../../../core/database/transaction-runner';
import { BASEBALL_AUDIT_ACTIONS } from '../../league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../../league/baseball-errors';
import { LeagueContextService } from '../../league/league-context.service';
import { PlayersRepository } from '../players.repository';
import { PlayerIdentityRepository } from './player-identity.repository';
import type { IdentityData, IdentityOwner, PlayerIdentityView, SetIdentityInput } from './player-identity.types';

/** `entityType` of the audit entries; their `entityId` is the player, who has at most one identity. */
export const PLAYER_IDENTITY_ENTITY_TYPE = 'playerIdentity';

/** What the audit entry names. Never the value, not even masked. */
const CHANGED_FIELDS = ['curp'] as const;

/**
 * Business rules of a player's CURP: it is validated, encrypted before it reaches the repository and
 * only leaves this service masked. No error, log or audit entry carries it.
 *
 * Uniqueness has no previous query: the unique indexes decide, so simultaneous requests get the same
 * answer as consecutive ones.
 *
 * Errors: not a CURP → 400 PLAYER_CURP_INVALID; notice not accepted or not the current version → 400
 * PLAYER_NOTICE_NOT_ACCEPTED; under 18 today in the league's time zone → 400 PLAYER_CURP_MINOR; missing
 * organization → 404 ORGANIZATION_NOT_FOUND; missing player (or one of another league) → 404
 * PLAYER_NOT_FOUND; the player has a CURP and `replace` is false → 409 PLAYER_CURP_ALREADY_SET; another
 * player of the league has that CURP → 409 PLAYER_CURP_TAKEN.
 */
@Injectable()
export class PlayerIdentityService {
  constructor(
    private readonly repository: PlayerIdentityRepository,
    private readonly players: PlayersRepository,
    private readonly encryption: FieldEncryptionService,
    private readonly leagueContext: LeagueContextService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
    private readonly clock: Clock,
  ) {}

  /** The player's CURP, masked; `null` when there is none. */
  async find(leagueId: string, playerId: string): Promise<PlayerIdentityView | null> {
    const owner = { leagueId, playerId };
    await this.assertPlayerExists(owner);
    const identity = await this.repository.findByPlayer(owner);
    if (identity === null) return null;
    return {
      curpMasked: maskCurp(this.encryption.decrypt(identity.curpEncrypted, aadOf(owner))),
      noticeVersion: identity.noticeVersion,
      noticeAcceptedAt: identity.noticeAcceptedAt,
    };
  }

  /**
   * Saves the first CURP of a player (`playerIdentity.set`) or, with `replace`, corrects the one they have
   * (`playerIdentity.replaced`). Both store the acceptance of the notice that came with the request.
   */
  async set(
    leagueId: string,
    playerId: string,
    input: SetIdentityInput,
    context: AuditContext,
  ): Promise<PlayerIdentityView> {
    const owner = { leagueId, playerId };
    const now = this.clock.now();
    const curp = acceptedCurpOf(input, now);
    const data: IdentityData = {
      curpEncrypted: this.encryption.encrypt(curp, aadOf(owner)),
      curpHash: this.encryption.fingerprint(`player.curp:${leagueId}`, curp),
      noticeVersion: input.noticeVersion,
      noticeAcceptedAt: now,
    };
    try {
      await this.transactions.run((session) => this.save(owner, data, input.replace, context, session));
    } catch (error: unknown) {
      throw toIdentityConflict(error);
    }
    return { curpMasked: maskCurp(curp), noticeVersion: data.noticeVersion, noticeAcceptedAt: now };
  }

  private async save(
    owner: IdentityOwner,
    data: IdentityData,
    replace: boolean,
    context: AuditContext,
    session: ClientSession,
  ): Promise<void> {
    await this.leagueContext.assertLeagueExists(owner.leagueId, session);
    await this.assertPlayerExists(owner, session);
    const exists = (await this.repository.findByPlayer(owner, session)) !== null;
    if (exists && !replace) throw conflict(BASEBALL_ERRORS.PLAYER_CURP_ALREADY_SET);
    if (exists) await this.repository.replace(owner, data, session);
    else await this.repository.create(owner, data, session);
    await this.auditLog.record(
      {
        action: exists ? BASEBALL_AUDIT_ACTIONS.PLAYER_IDENTITY_REPLACED : BASEBALL_AUDIT_ACTIONS.PLAYER_IDENTITY_SET,
        ...auditContextFields(context),
        organizationId: owner.leagueId,
        entityType: PLAYER_IDENTITY_ENTITY_TYPE,
        entityId: owner.playerId,
        changedFields: CHANGED_FIELDS,
      },
      session,
    );
  }

  private async assertPlayerExists({ leagueId, playerId }: IdentityOwner, session?: ClientSession): Promise<void> {
    if ((await this.players.findById(leagueId, playerId, session)) === null) {
      throw new AppError(BASEBALL_ERRORS.PLAYER_NOT_FOUND, HttpStatus.NOT_FOUND);
    }
  }
}

/** The normalized CURP of a request that may be stored; otherwise throws the code of the broken rule. */
function acceptedCurpOf(input: SetIdentityInput, now: Date): string {
  if (!input.noticeAccepted || input.noticeVersion !== CURP_NOTICE_VERSION) {
    throw new AppError(BASEBALL_ERRORS.PLAYER_NOTICE_NOT_ACCEPTED, HttpStatus.BAD_REQUEST);
  }
  const curp = normalizeCurp(input.curp);
  if (!isValidCurp(curp)) throw new AppError(BASEBALL_ERRORS.PLAYER_CURP_INVALID, HttpStatus.BAD_REQUEST);
  if (isCurpOfMinor(curp, leagueToday(now))) {
    throw new AppError(BASEBALL_ERRORS.PLAYER_CURP_MINOR, HttpStatus.BAD_REQUEST);
  }
  return curp;
}

/** Binds the encrypted CURP to its player: copied to another document it does not decrypt. */
function aadOf({ leagueId, playerId }: IdentityOwner): string {
  return `player-identity:${leagueId}:${playerId}`;
}

/** The 409 of the unique index that was violated; any other error as it is. */
function toIdentityConflict(error: unknown): unknown {
  if (!(error instanceof DuplicateKeyError)) return error;
  return error.fields.includes('playerId')
    ? conflict(BASEBALL_ERRORS.PLAYER_CURP_ALREADY_SET)
    : conflict(BASEBALL_ERRORS.PLAYER_CURP_TAKEN);
}

function conflict(code: (typeof BASEBALL_ERRORS)[keyof typeof BASEBALL_ERRORS]): AppError {
  return new AppError(code, HttpStatus.CONFLICT);
}
