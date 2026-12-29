import { leagueToday } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import type { PageRequest } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../common/time/clock';
import { type AuditContext, auditContextFields } from '../../core/audit-log/audit-actor';
import { AuditLogService } from '../../core/audit-log/audit-log.service';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { BASEBALL_AUDIT_ACTIONS } from '../league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../league/baseball-errors';
import { LeagueContextService } from '../league/league-context.service';
import { toConflict } from '../league/to-conflict';
import { TeamsService } from '../teams/teams.service';
import type { TeamRecord } from '../teams/teams.types';
import { TournamentsService } from '../tournaments/tournaments.service';
import { TeamEntriesRepository } from './team-entries.repository';
import type { CreateTeamEntryInput, TeamEntryRecord, TeamEntryTeamView, TeamEntryView } from './team-entries.types';

/** `entityType` of the audit log entries this service writes. */
export const TEAM_ENTRY_ENTITY_TYPE = 'teamEntry';

/** Fields a new entry stores, in the order `changedFields` lists them. */
const CREATED_FIELDS = ['tournamentId', 'teamId', 'joinedOn', 'status'] as const;

/**
 * Business rules of the teams registered in a tournament (team entries). It takes plain inputs, string
 * ids and the caller's `AuditContext`, returns entries with their team and throws `AppError` with a code.
 *
 * Every method takes the league of the route (`leagueId`, the organization) and the tournament first and
 * passes both to every query, so a tournament, team or entry of another league is the same 404 as a
 * missing one. Reads check the tournament first, so an unknown tournament answers TOURNAMENT_NOT_FOUND
 * and not an empty list.
 *
 * Registering runs in one transaction: it checks the league, locks the tournament
 * (`lockOpenTournament`: `draft` or `active`) and the team (`lockActiveTeam`), stores the entry with the
 * league's today as `joinedOn` and records `teamEntry.created` with field names only. The locks increase
 * the tournament's and the team's `revision`, so a concurrent status change, delete or deactivation
 * conflicts with the registration instead of both committing. The unique index `{ leagueId,
 * tournamentId, teamId }` decides a duplicate, also between concurrent requests: the loser answers 409.
 *
 * Errors: missing organization → 404 ORGANIZATION_NOT_FOUND; missing tournament → 404
 * TOURNAMENT_NOT_FOUND; `finished` or `cancelled` tournament → 409 TOURNAMENT_CLOSED; missing team → 404
 * TEAM_NOT_FOUND; inactive team → 409 TEAM_INACTIVE; the team already registered → 409
 * TEAM_ENTRY_EXISTS; missing entry → 404 TEAM_ENTRY_NOT_FOUND.
 */
@Injectable()
export class TeamEntriesService {
  constructor(
    private readonly repository: TeamEntriesRepository,
    private readonly leagueContext: LeagueContextService,
    private readonly tournaments: TournamentsService,
    private readonly teams: TeamsService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
    private readonly clock: Clock,
  ) {}

  /** Registers an active team in an open tournament of the league and records `teamEntry.created`. */
  async create(
    leagueId: string,
    tournamentId: string,
    input: CreateTeamEntryInput,
    context: AuditContext,
  ): Promise<TeamEntryView> {
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const tournament = await this.tournaments.lockOpenTournament(leagueId, tournamentId, session);
        const team = await this.teams.lockActiveTeam(leagueId, input.teamId, session);
        // The stored ids (lowercase), not the body's spelling.
        const created = await this.repository.create(
          { leagueId, tournamentId: tournament.id, teamId: team.id, joinedOn: leagueToday(this.clock.now()) },
          session,
        );
        await this.auditLog.record(
          {
            action: BASEBALL_AUDIT_ACTIONS.TEAM_ENTRY_CREATED,
            ...auditContextFields(context),
            organizationId: leagueId,
            entityType: TEAM_ENTRY_ENTITY_TYPE,
            entityId: created.id,
            changedFields: CREATED_FIELDS,
          },
          session,
        );
        return { ...created, team: teamViewOf(team) };
      });
    } catch (error) {
      throw toConflict(error, BASEBALL_ERRORS.TEAM_ENTRY_EXISTS);
    }
  }

  /** One page of the tournament's entries in registration order, each with its team (two queries per page). */
  async findPage(
    leagueId: string,
    tournamentId: string,
    request: PageRequest,
  ): Promise<PaginatedResponse<TeamEntryView>> {
    await this.tournaments.findById(leagueId, tournamentId);
    const { items, total } = await this.repository.findPage(leagueId, tournamentId, request);
    const teams = await this.teams.findByIds(leagueId, [...new Set(items.map(({ teamId }) => teamId))]);
    const byId = new Map(teams.map((team) => [team.id, team]));
    return {
      items: items.map((entry) => withTeam(entry, byId.get(entry.teamId))),
      total,
      page: request.page,
      limit: request.limit,
    };
  }

  /** Every entry of these teams in the league, in registration order (for the teams a manager manages). */
  findByTeams(leagueId: string, teamIds: readonly string[]): Promise<TeamEntryRecord[]> {
    return this.repository.findByTeams(leagueId, teamIds);
  }

  /**
   * The entry without its team, for the modules that hang off an entry (rosters); with `session`, read in
   * the caller's transaction. Missing entry, or one of another league or tournament → 404
   * TEAM_ENTRY_NOT_FOUND (the tournament itself is not checked: the caller does it).
   */
  async findRecord(
    leagueId: string,
    tournamentId: string,
    id: string,
    session?: ClientSession,
  ): Promise<TeamEntryRecord> {
    const found = await this.repository.findById(leagueId, tournamentId, id, session);
    if (found === null) throw new AppError(BASEBALL_ERRORS.TEAM_ENTRY_NOT_FOUND, HttpStatus.NOT_FOUND);
    return found;
  }

  /**
   * The entries of the tournament with these ids, each with its team, for the modules that show both
   * sides of a game (two queries: entries, then teams). The entries are read with `session` when given;
   * a missing id, or one of another league or tournament, is left out (the caller decides the error).
   */
  async findViews(
    leagueId: string,
    tournamentId: string,
    ids: readonly string[],
    session?: ClientSession,
  ): Promise<TeamEntryView[]> {
    const entries = await this.repository.findByIds(leagueId, tournamentId, [...new Set(ids)], session);
    if (entries.length === 0) return [];
    const teams = await this.teams.findByIds(leagueId, [...new Set(entries.map(({ teamId }) => teamId))]);
    const byId = new Map(teams.map((team) => [team.id, team]));
    return entries.map((entry) => withTeam(entry, byId.get(entry.teamId)));
  }

  async findById(leagueId: string, tournamentId: string, id: string): Promise<TeamEntryView> {
    await this.tournaments.findById(leagueId, tournamentId);
    const found = await this.repository.findById(leagueId, tournamentId, id);
    if (found === null) throw new AppError(BASEBALL_ERRORS.TEAM_ENTRY_NOT_FOUND, HttpStatus.NOT_FOUND);
    const [team] = await this.teams.findByIds(leagueId, [found.teamId]);
    return withTeam(found, team);
  }
}

function teamViewOf(team: TeamRecord): TeamEntryTeamView {
  return { id: team.id, name: team.name, slug: team.slug, colors: team.colors };
}

/**
 * The entry with its team. Teams are never deleted and the entry was written with a team of the same
 * league, so a missing one is a broken invariant (500), not a client error.
 */
function withTeam(entry: TeamEntryRecord, team: TeamRecord | undefined): TeamEntryView {
  if (team === undefined) throw new Error('A team entry points to a missing team');
  return { ...entry, team: teamViewOf(team) };
}
