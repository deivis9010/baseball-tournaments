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
import { PLAYER_ENTITY_TYPE } from '../players.service';
import { PlayersRepository } from '../players.repository';
import type { PlayerRecord } from '../players.types';
import { PlayerIdentityRepository } from './player-identity.repository';
import type { IdentityData, IdentityOwner, PlayerIdentityView, SetIdentityInput } from './player-identity.types';

/** `entityType` of the audit entries; their `entityId` is the player, who has at most one identity. */
export const PLAYER_IDENTITY_ENTITY_TYPE = 'playerIdentity';

/** What the audit entry names. Never the value, not even masked. */
const CHANGED_FIELDS = ['curp'] as const;

/** `reason` of a `player.searchedByCurp` entry: whether a player had the CURP. Never the CURP or its hash. */
export const CURP_SEARCH_REASONS = { FOUND: 'found', NOT_FOUND: 'notFound' } as const;

/**
 * Business rules of a player's CURP: it is validated, encrypted before it reaches the repository and
 * only leaves this service masked. No error, log or audit entry carries it.
 *
 * Every id bound into the AAD or the fingerprint, or written to the audit log, comes from the stored
 * documents (canonical lowercase hex), never from the route text.
 *
 * Uniqueness has no previous query: the unique indexes decide, so simultaneous requests get the same
 * answer as consecutive ones.
 *
 * Revealing the full CURP and searching a player by CURP are reads, but each one writes its audit entry
 * before answering: when the entry cannot be written, the request fails (generic 500) and nothing is
 * returned, so no CURP leaves the API unrecorded.
 *
 * Errors: not a CURP → 400 PLAYER_CURP_INVALID; notice not accepted or not the current version → 400
 * PLAYER_NOTICE_NOT_ACCEPTED; under 18 today in the league's time zone → 400 PLAYER_CURP_MINOR; missing
 * organization → 404 ORGANIZATION_NOT_FOUND; missing player (or one of another league) → 404
 * PLAYER_NOT_FOUND (also a search by CURP that finds nobody, or under an organization that does not exist); a reveal for a player without a CURP → 404
 * PLAYER_CURP_NOT_SET; the player has a CURP and `replace` is false → 409 PLAYER_CURP_ALREADY_SET; another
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
    const owner = await this.ownerOf(leagueId, playerId);
    const identity = await this.repository.findByPlayer(owner);
    if (identity === null) return null;
    return {
      curpMasked: maskCurp(this.encryption.decrypt(identity.curpEncrypted, aadOf(owner))),
      noticeVersion: identity.noticeVersion,
      noticeAcceptedAt: identity.noticeAcceptedAt,
    };
  }

  /**
   * The full CURP of a player, after recording `playerIdentity.revealed` (no value in the entry). It is
   * decrypted first, so a corrupt value fails (500) without an entry for a reveal that did not happen.
   */
  async reveal(leagueId: string, playerId: string, context: AuditContext): Promise<string> {
    const owner = await this.ownerOf(leagueId, playerId);
    const identity = await this.repository.findByPlayer(owner);
    if (identity === null) throw new AppError(BASEBALL_ERRORS.PLAYER_CURP_NOT_SET, HttpStatus.NOT_FOUND);
    const curp = this.encryption.decrypt(identity.curpEncrypted, aadOf(owner));
    await this.auditLog.record({
      action: BASEBALL_AUDIT_ACTIONS.PLAYER_IDENTITY_REVEALED,
      ...auditContextFields(context),
      organizationId: owner.leagueId,
      entityType: PLAYER_IDENTITY_ENTITY_TYPE,
      entityId: owner.playerId,
    });
    return curp;
  }

  /**
   * The player of the league with this CURP, found by its fingerprint only (exact, nothing decrypted).
   * Records `player.searchedByCurp` with `reason` `found` (and the player) or `notFound`; a text that is
   * not a CURP is rejected before any lookup and records nothing. A CURP of another league is not found:
   * the fingerprint carries the league. Like the other reads, an organization that does not exist (only
   * a super admin gets this far) answers PLAYER_NOT_FOUND, with no entry: nothing was searched.
   */
  async findPlayerByCurp(leagueId: string, typedCurp: string, context: AuditContext): Promise<PlayerRecord> {
    const curp = normalizeCurp(typedCurp);
    if (!isValidCurp(curp)) throw new AppError(BASEBALL_ERRORS.PLAYER_CURP_INVALID, HttpStatus.BAD_REQUEST);
    const canonicalLeagueId = await this.leagueContext.findLeagueId(leagueId);
    if (canonicalLeagueId === null) throw playerNotFound();
    const playerId = await this.repository.findPlayerIdByHash(
      canonicalLeagueId,
      fingerprintOf(this.encryption, canonicalLeagueId, curp),
    );
    const player = playerId === null ? null : await this.players.findById(canonicalLeagueId, playerId);
    await this.auditLog.record({
      action: BASEBALL_AUDIT_ACTIONS.PLAYER_SEARCHED_BY_CURP,
      ...auditContextFields(context),
      organizationId: canonicalLeagueId,
      entityType: PLAYER_ENTITY_TYPE,
      ...(player === null
        ? { reason: CURP_SEARCH_REASONS.NOT_FOUND }
        : { entityId: player.id, reason: CURP_SEARCH_REASONS.FOUND }),
    });
    if (player === null) throw playerNotFound();
    return player;
  }

  /**
   * Saves the first CURP of a player (`playerIdentity.set`) or, with `replace`, corrects the one they have
   * (`playerIdentity.replaced`). Both store the acceptance of the notice that came with the request. The
   * CURP is encrypted inside the transaction, once the stored player gives the canonical ids it is bound to.
   */
  async set(
    leagueId: string,
    playerId: string,
    input: SetIdentityInput,
    context: AuditContext,
  ): Promise<PlayerIdentityView> {
    const now = this.clock.now();
    const curp = acceptedCurpOf(input, now);
    try {
      await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const owner = await this.ownerOf(leagueId, playerId, session);
        const data: IdentityData = {
          curpEncrypted: this.encryption.encrypt(curp, aadOf(owner)),
          curpHash: fingerprintOf(this.encryption, owner.leagueId, curp),
          noticeVersion: input.noticeVersion,
          noticeAcceptedAt: now,
        };
        await this.save(owner, data, input.replace, context, session);
      });
    } catch (error: unknown) {
      throw toIdentityConflict(error);
    }
    return { curpMasked: maskCurp(curp), noticeVersion: input.noticeVersion, noticeAcceptedAt: now };
  }

  private async save(
    owner: IdentityOwner,
    data: IdentityData,
    replace: boolean,
    context: AuditContext,
    session: ClientSession,
  ): Promise<void> {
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

  /**
   * The owner of an identity with the canonical ids of the stored player (lowercase hex, as Mongo gives
   * them), never the text of the route: the AAD, the fingerprint and the audit entry must not depend on
   * how a client wrote an id. Missing player (or one of another league) → 404 PLAYER_NOT_FOUND.
   */
  private async ownerOf(leagueId: string, playerId: string, session?: ClientSession): Promise<IdentityOwner> {
    const player = await this.players.findById(leagueId, playerId, session);
    if (player === null) throw playerNotFound();
    return { leagueId: player.leagueId, playerId: player.id };
  }
}

function playerNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.PLAYER_NOT_FOUND, HttpStatus.NOT_FOUND);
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

/** Fingerprint of a normalized CURP, scoped to its league: the same CURP in two leagues gives unrelated values. */
function fingerprintOf(encryption: FieldEncryptionService, leagueId: string, curp: string): string {
  return encryption.fingerprint(`player.curp:${leagueId}`, curp);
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
