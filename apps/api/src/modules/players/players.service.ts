import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import type { PageRequest } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import type { DomainAuditAction } from '../../core/audit-log/audit-actions';
import { type AuditContext, auditContextFields } from '../../core/audit-log/audit-actor';
import { AuditLogService } from '../../core/audit-log/audit-log.service';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { BASEBALL_AUDIT_ACTIONS } from '../league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../league/baseball-errors';
import { LeagueContextService } from '../league/league-context.service';
import { playerNormalizedName } from './player-name';
import { PlayersRepository } from './players.repository';
import type {
  CreatePlayerInput,
  PlayerChanges,
  PlayerListFilter,
  PlayerRecord,
  UpdatePlayerData,
  UpdatePlayerInput,
} from './players.types';

/** `entityType` of the audit log entries this service writes. */
export const PLAYER_ENTITY_TYPE = 'player';

/** Fields a player has besides its revision, in the order `changedFields` lists them. */
const PLAYER_FIELDS = ['firstName', 'lastName', 'bats', 'throws'] as const;

/**
 * Business rules of the league's players. It takes plain inputs, string ids and the caller's
 * `AuditContext`, returns plain records and throws `AppError` with a code.
 *
 * Every method takes the league of the route (`leagueId`, the organization) first and passes it to
 * every query, so a player of another league is the same 404 as a missing one. Every write runs in one
 * transaction that first checks that the league exists (a super admin passes the route policy for any
 * id) and ends with its audit entry, which holds field names only, never values: a name is personal
 * data. Two players may share a name, and a player is never deleted.
 *
 * Concurrent edits: an update names the `revision` it is based on. When the player changed meanwhile
 * nothing is written, so nobody overwrites a change they have not seen.
 *
 * Errors: missing organization → 404 ORGANIZATION_NOT_FOUND; missing player (or one of another league)
 * → 404 PLAYER_NOT_FOUND; an update based on an older revision → 409 PLAYER_REVISION_CONFLICT.
 */
@Injectable()
export class PlayersService {
  constructor(
    private readonly repository: PlayersRepository,
    private readonly leagueContext: LeagueContextService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
  ) {}

  /** Creates a player and records `player.created`. */
  async create(leagueId: string, input: CreatePlayerInput, context: AuditContext): Promise<PlayerRecord> {
    return this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      return this.createInTransaction(leagueId, input, context, session);
    });
  }

  /**
   * For the modules that create a player with their own write (a roster proposal): creates it and records
   * `player.created` inside the caller's transaction. The caller has checked the league.
   */
  async createInTransaction(
    leagueId: string,
    input: CreatePlayerInput,
    context: AuditContext,
    session: ClientSession,
  ): Promise<PlayerRecord> {
    const created = await this.repository.create(
      { ...input, leagueId, normalizedName: playerNormalizedName(input) },
      session,
    );
    const fields = PLAYER_FIELDS.filter((field) => input[field] !== undefined);
    await this.record(BASEBALL_AUDIT_ACTIONS.PLAYER_CREATED, leagueId, created.id, context, session, fields);
    return created;
  }

  /**
   * For the roster rules, inside the caller's transaction: increases the player's internal
   * `rosterRevision` (its public `revision` stays), so two transactions that read the same player's
   * entries conflict and one is retried on a fresh snapshot. Missing player (or one of another league)
   * → 404 PLAYER_NOT_FOUND.
   */
  async lockForRoster(leagueId: string, id: string, session: ClientSession): Promise<PlayerRecord> {
    const locked = await this.repository.bumpRosterRevision(leagueId, id, session);
    if (locked === null) throw playerNotFound();
    return locked;
  }

  /** The players of the league with these ids, in no particular order; a missing id is left out. */
  findByIds(leagueId: string, ids: readonly string[]): Promise<PlayerRecord[]> {
    return this.repository.findByIds(leagueId, ids);
  }

  /** One page of the league's players ordered by name, optionally only those whose name matches a search. */
  async findPage(
    leagueId: string,
    filter: PlayerListFilter,
    request: PageRequest,
  ): Promise<PaginatedResponse<PlayerRecord>> {
    const { items, total } = await this.repository.findPage(leagueId, filter, request);
    return { items, total, page: request.page, limit: request.limit };
  }

  async findById(leagueId: string, id: string): Promise<PlayerRecord> {
    const found = await this.repository.findById(leagueId, id);
    if (found === null) throw playerNotFound();
    return found;
  }

  /**
   * Changes the given fields and records `player.updated` with the names of those whose value really
   * changes. An update that changes nothing writes and records nothing and keeps the revision, but an
   * older revision is rejected all the same.
   */
  async update(leagueId: string, id: string, input: UpdatePlayerInput, context: AuditContext): Promise<PlayerRecord> {
    return this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const current = await this.repository.findById(leagueId, id, session);
      if (current === null) throw playerNotFound();
      if (current.revision !== input.revision) throw revisionConflict();
      const patch = changesOf(current, input.changes);
      const changedFields = PLAYER_FIELDS.filter((field) => patch[field] !== undefined);
      if (changedFields.length === 0) return current;
      const updated = await this.repository.update(
        leagueId,
        current.id,
        current.revision,
        withNormalizedName(current, patch),
        session,
      );
      // It was there a moment ago and players are never deleted: someone else changed it in between.
      if (updated === null) throw revisionConflict();
      await this.record(BASEBALL_AUDIT_ACTIONS.PLAYER_UPDATED, leagueId, updated.id, context, session, changedFields);
      return updated;
    });
  }

  private async record(
    action: DomainAuditAction,
    leagueId: string,
    playerId: string,
    context: AuditContext,
    session: ClientSession,
    changedFields: readonly string[],
  ): Promise<void> {
    await this.auditLog.record(
      {
        action,
        ...auditContextFields(context),
        organizationId: leagueId,
        entityType: PLAYER_ENTITY_TYPE,
        entityId: playerId,
        changedFields,
      },
      session,
    );
  }
}

/**
 * The part of `changes` that changes `current`: a field equal to the stored value is dropped, and
 * removing (`null`) a field the player does not have is no change either.
 */
function changesOf(current: PlayerRecord, changes: PlayerChanges): PlayerChanges {
  const { firstName, lastName, bats, throws } = changes;
  return {
    ...(firstName !== undefined && firstName !== current.firstName ? { firstName } : {}),
    ...(lastName !== undefined && lastName !== current.lastName ? { lastName } : {}),
    ...(bats !== undefined && (bats ?? undefined) !== current.bats ? { bats } : {}),
    ...(throws !== undefined && (throws ?? undefined) !== current.throws ? { throws } : {}),
  };
}

/** Adds the search name of the resulting full name when either name changes. */
function withNormalizedName(current: PlayerRecord, patch: PlayerChanges): UpdatePlayerData {
  if (patch.firstName === undefined && patch.lastName === undefined) return patch;
  const normalizedName = playerNormalizedName({
    firstName: patch.firstName ?? current.firstName,
    lastName: patch.lastName ?? current.lastName,
  });
  return { ...patch, normalizedName };
}

function playerNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.PLAYER_NOT_FOUND, HttpStatus.NOT_FOUND);
}

function revisionConflict(): AppError {
  return new AppError(BASEBALL_ERRORS.PLAYER_REVISION_CONFLICT, HttpStatus.CONFLICT);
}
