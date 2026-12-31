import {
  isRosterPlayerHidden,
  isValidRosterNumber,
  leagueToday,
  ROSTER_DECISIONS,
  ROSTER_ENTRY_STATUSES,
  ROSTER_PLAYER_SOURCES,
  ROSTER_STATUS_CHANGES,
  type RosterEntryStatus,
  type RosterPlayerRegisteredDetails,
  type RosterPlayerSource,
} from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES, type PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import { type PageRequest, skipFor } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../common/time/clock';
import { type AuditContext, auditContextFields } from '../../core/audit-log/audit-actor';
import { AuditLogService } from '../../core/audit-log/audit-log.service';
import type { AuditLogEntry } from '../../core/audit-log/audit-log.types';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { auditReasonOf } from '../league/audit-reason';
import { BASEBALL_AUDIT_ACTIONS } from '../league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../league/baseball-errors';
import { LeagueContextService } from '../league/league-context.service';
import { TeamAccessService } from '../league/team-access.service';
import { PlayerIdentityService } from '../players/identity/player-identity.service';
import { PlayersService } from '../players/players.service';
import type { PlayerRecord } from '../players/players.types';
import { TeamEntriesService } from '../team-entries/team-entries.service';
import { TeamsService } from '../teams/teams.service';
import type { TeamEntryRecord } from '../team-entries/team-entries.types';
import { TournamentsService } from '../tournaments/tournaments.service';
import type { TournamentRecord } from '../tournaments/tournaments.types';
import { findRosterRuleViolation, type RosterRuleViolation } from './roster-rules';
import { RostersRepository } from './rosters.repository';
import type {
  ChangeRosterEntryStatusInput,
  DecideRosterEntryInput,
  NewRosterPlayerInput,
  PlayerRosterHistoryView,
  ProposedRosterEntryView,
  ProposeRosterEntryInput,
  RosterDecisionData,
  RosterEntryRecord,
  RosterEntryView,
  RosterStatusChangeData,
} from './rosters.types';

/** `entityType` of the audit log entries this service writes. */
export const ROSTER_ENTRY_ENTITY_TYPE = 'rosterEntry';

/** `entityType` of a rejected proposal's entry: no roster entry exists, so it names the team entry. */
export const TEAM_ENTRY_ENTITY_TYPE = 'teamEntry';

/** `reason` of a `rosterEntry.approved` entry: whether the player had a CURP or the board made an exception. */
export const APPROVAL_REASONS = { WITH_CURP: 'withCurp', CURP_EXCEPTION: 'curpException' } as const;

/** The status of a refused proposal (`AppError.status` is a plain number). */
const CONFLICT_STATUS: number = HttpStatus.CONFLICT;

/** Fields a new entry stores, in the order `changedFields` lists them. */
const PROPOSED_FIELDS = ['playerId', 'number', 'positions', 'status'] as const;

/** A player of a proposal, resolved in its transaction. */
interface ResolvedPlayer {
  readonly player: PlayerRecord;
  readonly source: RosterPlayerSource;
  readonly hasCurp: boolean;
}

/** What the transaction of a proposal needs from the checks made before it. */
interface ProposalContext {
  readonly leagueId: string;
  /** The league id as stored (lowercase), for the audit entries. */
  readonly canonicalLeagueId: string;
  readonly tournamentId: string;
  readonly teamEntryId: string;
  readonly input: ProposeRosterEntryInput;
  /** The normalized CURP of a new player, already accepted (`acceptCurp`). */
  readonly curp: string | undefined;
  readonly isBoard: boolean;
  readonly actorId: string;
  readonly context: AuditContext;
}

/**
 * Business rules of the roster entries (a player on a team's roster for one tournament). It takes plain
 * inputs, string ids, the caller and its `AuditContext`, returns entries with their player and throws
 * `AppError` with a code.
 *
 * Access (OWASP A01): the routes let the board and managers propose and release, and the board, scorers
 * and managers read; this service keeps the decisions to the board and narrows a manager to its own teams
 * (`TeamAccessService`): another team's entry → 403 FORBIDDEN, another team's history is left out. Every query filters by the league of the route, so an entry or tournament of another league
 * is a 404. The access check reads the entry before the transaction, so a manager of another team gets
 * 403 whatever the state of the tournament.
 *
 * A proposal runs in one transaction, always in this order: it checks the league, locks the tournament
 * (`lockOpenTournament`: draft or active), reads the team entry, checks that no active player of the team
 * has the number, and only then resolves the player (an existing one, a new one, or the league's player
 * who already has the new player's CURP), locks the player (`lockForRoster`), reads every entry of the
 * player and applies `findRosterRuleViolation`, stores the entry `proposed` and records
 * `rosterEntry.proposed` (`reason`: where the player came from). New players and CURPs record
 * `player.created` and `playerIdentity.set` in the same transaction, so a failed rule leaves no player
 * behind. Every check that does not depend on the player comes before the CURP is looked up, so a taken
 * number (or a closed tournament) answers the same whoever the CURP belongs to.
 *
 * Write skew: snapshot isolation alone would let two proposals of the same player (two teams, or two
 * tournaments of a season) both pass the rules. Both locks increase a counter in the transaction, so two
 * proposals in one tournament, or of one player, write the same document: one conflicts and is retried
 * on a fresh snapshot, where it sees the other. The unique index `{ leagueId, tournamentId, playerId }`
 * (partial `active`) is the last barrier.
 *
 * Same new CURP twice at once: both transactions create a player and its identity; the second one's
 * identity clashes with the first (a write conflict, retried, or a duplicate key). On a duplicate key of
 * the CURP the whole proposal runs once more, finds the first player by its CURP and links to it, so no
 * second player is created and the usual rules answer.
 *
 * Linking by CURP: a new player whose CURP is already registered in the league gets no new player or
 * identity; the entry points to that player (typed names are ignored), is stored with `linkedByCurp` and
 * the answer says `matchedByCurp`. Only the board learns who that player is: for anyone else the answer
 * and the roster carry `playerId: null` and `player: null` until the board approves the entry, so typing
 * a CURP is not a way to learn whose it is (the search by CURP is board only and audited).
 *
 * Rejected attempts that could probe a player: when a proposal of a new player with a CURP (any caller),
 * or of an existing player by someone who is not the board, ends in a 409 (a rule, the number, the CURP
 * race, a closed tournament), `rosterEntry.proposalRejected` is recorded after the transaction was rolled back (`entityType` `teamEntry`, the entry's id, `reason` the code in camel case; never the CURP
 * or its fingerprint). If that entry cannot be written the request fails (generic 500), like the search.
 *
 * Errors: `number` not 0–99 → 400 ROSTER_NUMBER_INVALID; CURP rules → 400 PLAYER_CURP_INVALID /
 * PLAYER_CURP_MINOR / PLAYER_NOTICE_NOT_ACCEPTED; missing organization → 404 ORGANIZATION_NOT_FOUND;
 * missing tournament → 404 TOURNAMENT_NOT_FOUND; missing entry → 404 TEAM_ENTRY_NOT_FOUND; missing player
 * → 404 PLAYER_NOT_FOUND; a manager of another team → 403 FORBIDDEN; closed tournament → 409
 * TOURNAMENT_CLOSED; the rules → 409
 * ROSTER_PLAYER_ALREADY_REGISTERED (`details.teamEntryId` for the board only) /
 * ROSTER_TRANSFER_LIMIT_REACHED / ROSTER_ONE_CATEGORY_PER_SEASON; the number in use → 409 ROSTER_NUMBER_TAKEN.
 */
@Injectable()
export class RostersService {
  constructor(
    private readonly repository: RostersRepository,
    private readonly leagueContext: LeagueContextService,
    private readonly access: TeamAccessService,
    private readonly tournaments: TournamentsService,
    private readonly teamEntries: TeamEntriesService,
    private readonly teams: TeamsService,
    private readonly players: PlayersService,
    private readonly identities: PlayerIdentityService,
    private readonly auditLog: AuditLogService,
    private readonly transactions: TransactionRunner,
    private readonly clock: Clock,
  ) {}

  /** Proposes a player for the roster of a team entry and records `rosterEntry.proposed`. */
  async propose(
    leagueId: string,
    tournamentId: string,
    teamEntryId: string,
    input: ProposeRosterEntryInput,
    caller: AuthenticatedUser,
    context: AuditContext,
  ): Promise<ProposedRosterEntryView> {
    if (!isValidRosterNumber(input.number)) {
      throw new AppError(BASEBALL_ERRORS.ROSTER_NUMBER_INVALID, HttpStatus.BAD_REQUEST);
    }
    const curp = acceptedCurpOf(this.identities, input);
    const entry = await this.readableEntry(leagueId, tournamentId, teamEntryId);
    this.access.assertCanManageTeam(caller, leagueId, entry.teamId);
    const proposal: ProposalContext = {
      leagueId,
      canonicalLeagueId: entry.leagueId,
      tournamentId: entry.tournamentId,
      teamEntryId: entry.id,
      input,
      curp,
      isBoard: this.access.canManageEveryTeam(caller, leagueId),
      actorId: caller.id,
      context,
    };
    try {
      return await this.proposeWithRetry(proposal);
    } catch (error: unknown) {
      if (isProbe(proposal) && error instanceof AppError && error.status === CONFLICT_STATUS) {
        await this.recordRejected(proposal, error);
      }
      throw error;
    }
  }

  /**
   * A status change of an entry, in one transaction: the board's decision on a `proposed` entry (approve
   * or reject) or the release of an `approved` one. Who: a decision is the board's (anyone else → 403
   * FORBIDDEN); a release is the board's or a manager's of the entry's team (`assertCanManageTeam`, 403
   * otherwise). The route already turns away scorers. The access check reads the team entry before the
   * transaction, like a proposal.
   *
   * In the transaction it checks the league, locks the tournament (`lockOpenTournament`: draft or active,
   * which also serializes status changes and proposals of the tournament), reads the entry again (404
   * ROSTER_ENTRY_NOT_FOUND), checks the revision (409 ROSTER_ENTRY_REVISION_CONFLICT) and the status
   * (`proposed` for a decision, `approved` for a release; 409 ROSTER_STATUS_TRANSITION_INVALID, so
   * `rejected` and `released` are final), and locks the player (`lockForRoster`, against write skew with
   * proposals of other tournaments).
   *
   * Approve: the player needs a CURP or the board's `curpExceptionReason` (409 ROSTER_CURP_REQUIRED; with
   * a CURP the exception is not stored); the roster rules are checked again without the entry itself,
   * since the state may have changed after the proposal (409 ROSTER_TRANSFER_LIMIT_REACHED /
   * ROSTER_ONE_CATEGORY_PER_SEASON); no other approved entry of the team may have the number (409
   * ROSTER_NUMBER_TAKEN, the unique index `{ leagueId, teamEntryId, number }` partial `approved` is the
   * last barrier). Stores `from`, the league date of today. Records `rosterEntry.approved` (`reason`
   * `withCurp` / `curpException`, never the text).
   *
   * Reject: `rejected`, `active: false` and the reason for the team, so the player is free for another
   * team and the entry does not count for `transfersPerPlayer`. Records `rosterEntry.rejected`.
   *
   * Release: `released`, `active: false`, the reason for the team and `to`, the league date of today. The
   * number is free again and the player may be proposed again (to the same team always; to another one
   * only within `transfersPerPlayer`, since a released entry still counts). Records `rosterEntry.released`.
   * The texts of a rejection or release are never written to the audit log.
   *
   * No roster deadline applies: rules.md counts the proposal date, not the approval date.
   */
  async changeStatus(
    leagueId: string,
    tournamentId: string,
    teamEntryId: string,
    id: string,
    input: ChangeRosterEntryStatusInput,
    caller: AuthenticatedUser,
    context: AuditContext,
  ): Promise<RosterEntryView> {
    const teamEntry = await this.readableEntry(leagueId, tournamentId, teamEntryId);
    const isBoard = this.access.canManageEveryTeam(caller, leagueId);
    if (input.status === ROSTER_STATUS_CHANGES.RELEASED) {
      this.access.assertCanManageTeam(caller, leagueId, teamEntry.teamId);
    } else if (!isBoard) {
      throw new AppError(ERROR_CODES.FORBIDDEN, HttpStatus.FORBIDDEN);
    }
    try {
      return await this.transactions.run(async (session) => {
        await this.leagueContext.assertLeagueExists(leagueId, session);
        const tournament = await this.tournaments.lockOpenTournament(leagueId, teamEntry.tournamentId, session);
        const current = await this.repository.findInTeamEntry(leagueId, teamEntry.id, id, session);
        if (current === null) throw rosterEntryNotFound();
        if (current.revision !== input.revision) {
          throw new AppError(BASEBALL_ERRORS.ROSTER_ENTRY_REVISION_CONFLICT, HttpStatus.CONFLICT);
        }
        if (current.status !== statusBefore(input)) {
          throw new AppError(BASEBALL_ERRORS.ROSTER_STATUS_TRANSITION_INVALID, HttpStatus.CONFLICT);
        }
        const player = await this.players.lockForRoster(tournament.leagueId, current.playerId, session);
        const hasCurp = (await this.identities.playerIdsWithCurp(tournament.leagueId, [player.id], session)).has(
          player.id,
        );
        const data = await this.statusChangeOf(tournament, current, input, hasCurp, caller.id, session);
        const updated = await this.repository.changeStatus(
          tournament.leagueId,
          current.id,
          current.revision,
          data,
          session,
        );
        if (updated === null) throw new AppError(BASEBALL_ERRORS.ROSTER_ENTRY_REVISION_CONFLICT, HttpStatus.CONFLICT);
        await this.auditLog.record(statusChangeAudit(updated, data, context), session);
        return toView(updated, player, hasCurp, isBoard);
      });
    } catch (error: unknown) {
      throw toRosterConflict(error);
    }
  }

  /** What a status change writes, after the checks of an approval. */
  private async statusChangeOf(
    tournament: TournamentRecord,
    entry: RosterEntryRecord,
    input: ChangeRosterEntryStatusInput,
    hasCurp: boolean,
    actorId: string,
    session: ClientSession,
  ): Promise<RosterStatusChangeData> {
    const now = this.clock.now();
    switch (input.status) {
      case ROSTER_STATUS_CHANGES.APPROVED:
        return this.approvalOf(tournament, entry, input, hasCurp, actorId, session);
      case ROSTER_STATUS_CHANGES.REJECTED:
        return { status: input.status, resolvedAt: now, resolvedBy: actorId, reason: input.reason };
      case ROSTER_STATUS_CHANGES.RELEASED:
        return {
          status: input.status,
          releasedAt: now,
          releasedBy: actorId,
          to: leagueToday(now),
          reason: input.reason,
        };
    }
  }

  /** What an approval writes, after its checks (CURP or exception, the rules again, the number). */
  private async approvalOf(
    tournament: TournamentRecord,
    entry: RosterEntryRecord,
    input: Extract<DecideRosterEntryInput, { status: 'approved' }>,
    hasCurp: boolean,
    actorId: string,
    session: ClientSession,
  ): Promise<RosterDecisionData> {
    if (!hasCurp && input.curpExceptionReason === undefined) {
      throw new AppError(BASEBALL_ERRORS.ROSTER_CURP_REQUIRED, HttpStatus.CONFLICT);
    }
    const others = (await this.repository.findByPlayer(tournament.leagueId, entry.playerId, session)).filter(
      ({ id }) => id !== entry.id,
    );
    const violation = findRosterRuleViolation(others, {
      seasonId: tournament.seasonId,
      tournamentId: tournament.id,
      teamEntryId: entry.teamEntryId,
      settings: tournament.settings,
    });
    if (violation !== null) throw violationError(violation, true);
    if (
      await this.repository.hasApprovedNumber(tournament.leagueId, entry.teamEntryId, entry.number, entry.id, session)
    ) {
      throw new AppError(BASEBALL_ERRORS.ROSTER_NUMBER_TAKEN, HttpStatus.CONFLICT);
    }
    const now = this.clock.now();
    return {
      status: ROSTER_DECISIONS.APPROVED,
      resolvedAt: now,
      resolvedBy: actorId,
      from: leagueToday(now),
      ...(hasCurp || input.curpExceptionReason === undefined ? {} : { curpExceptionReason: input.curpExceptionReason }),
    };
  }

  /**
   * One page of a team entry's roster by number, each entry with its player (two more queries per page).
   * Board, scorers and the team's managers read it; another manager → 403 FORBIDDEN.
   */
  async findPage(
    leagueId: string,
    tournamentId: string,
    teamEntryId: string,
    caller: AuthenticatedUser,
    request: PageRequest,
  ): Promise<PaginatedResponse<RosterEntryView>> {
    const entry = await this.readableEntry(leagueId, tournamentId, teamEntryId);
    this.access.assertCanReadTeam(caller, leagueId, entry.teamId);
    const isBoard = this.access.canManageEveryTeam(caller, leagueId);
    const { items, total } = await this.repository.findPage(leagueId, entry.id, request);
    const playerIds = [...new Set(items.map(({ playerId }) => playerId))];
    const [players, withCurp] = await Promise.all([
      this.players.findByIds(leagueId, playerIds),
      this.identities.playerIdsWithCurp(leagueId, playerIds),
    ]);
    const byId = new Map(players.map((player) => [player.id, player]));
    return {
      items: items.map((item) => toView(item, byId.get(item.playerId), withCurp.has(item.playerId), isBoard)),
      total,
      page: request.page,
      limit: request.limit,
    };
  }

  /**
   * One page of a player's roster history in the league, newest proposal first, each entry with its
   * tournament and team names. 404 PLAYER_NOT_FOUND for a player of another league. What each caller sees:
   * the board every entry; a scorer every entry that names the player (`isRosterPlayerHidden`); a manager
   * only the entries of its own teams that name the player, so another team's history and a hidden
   * proposal stay out of sight. A player has a handful of entries, so they are filtered and paged in
   * memory, and `total` counts only what the caller sees.
   */
  async findPlayerHistory(
    leagueId: string,
    playerId: string,
    caller: AuthenticatedUser,
    request: PageRequest,
  ): Promise<PaginatedResponse<PlayerRosterHistoryView>> {
    const player = await this.players.findById(leagueId, playerId);
    const isBoard = this.access.canManageEveryTeam(caller, leagueId);
    const readsEveryTeam = this.access.canReadEveryTeam(caller, leagueId);
    const managed = new Set(this.access.managedTeamIds(caller, leagueId));
    const visible = (await this.repository.findByPlayer(player.leagueId, player.id))
      .filter((entry) => isBoard || (!isRosterPlayerHidden(entry) && (readsEveryTeam || managed.has(entry.teamId))))
      .reverse();
    const start = skipFor(request);
    const items = visible.slice(start, start + request.limit);
    const [tournaments, teams, withCurp] = await Promise.all([
      this.tournaments.findByIds(leagueId, [...new Set(items.map(({ tournamentId }) => tournamentId))]),
      this.teams.findByIds(leagueId, [...new Set(items.map(({ teamId }) => teamId))]),
      this.identities.playerIdsWithCurp(leagueId, [player.id]),
    ]);
    const tournamentById = new Map(tournaments.map(({ id, name }) => [id, { id, name }]));
    const teamById = new Map(teams.map(({ id, name }) => [id, { id, name }]));
    return {
      items: items.map((entry) => {
        const tournament = tournamentById.get(entry.tournamentId);
        const team = teamById.get(entry.teamId);
        if (tournament === undefined || team === undefined) {
          throw new Error('A roster entry points to a missing tournament or team');
        }
        return { ...toView(entry, player, withCurp.has(player.id), isBoard), tournament, team };
      }),
      total: visible.length,
      page: request.page,
      limit: request.limit,
    };
  }

  /**
   * For the result capture: every entry of these team entries (the two sides of a game), whatever its
   * status, by team entry then number, read with `session` when given. No access check and no
   * redaction: the caller decides who sees what (`isRosterPlayerHidden`).
   */
  findInTeamEntries(
    leagueId: string,
    teamEntryIds: readonly string[],
    session?: ClientSession,
  ): Promise<RosterEntryRecord[]> {
    return this.repository.findInTeamEntries(leagueId, teamEntryIds, session);
  }

  /** The team entry of the route: the tournament first (404 TOURNAMENT_NOT_FOUND), then the entry. */
  private async readableEntry(leagueId: string, tournamentId: string, teamEntryId: string): Promise<TeamEntryRecord> {
    await this.tournaments.findById(leagueId, tournamentId);
    return this.teamEntries.findRecord(leagueId, tournamentId, teamEntryId);
  }

  /** One run of the proposal; when another one stored the same new CURP first, a second run links to it. */
  private async proposeWithRetry(proposal: ProposalContext): Promise<ProposedRosterEntryView> {
    try {
      return await this.proposeOnce(proposal);
    } catch (error: unknown) {
      if (!isCurpRace(error)) throw toRosterConflict(error);
    }
    try {
      return await this.proposeOnce(proposal);
    } catch (error: unknown) {
      throw toRosterConflict(error);
    }
  }

  /** `rosterEntry.proposalRejected`, outside the rolled back transaction. Never the CURP or its fingerprint. */
  private async recordRejected(proposal: ProposalContext, error: AppError): Promise<void> {
    await this.auditLog.record({
      action: BASEBALL_AUDIT_ACTIONS.ROSTER_ENTRY_PROPOSAL_REJECTED,
      ...auditContextFields(proposal.context),
      organizationId: proposal.canonicalLeagueId,
      entityType: TEAM_ENTRY_ENTITY_TYPE,
      entityId: proposal.teamEntryId,
      reason: auditReasonOf(error.code),
    });
  }

  private proposeOnce(proposal: ProposalContext): Promise<ProposedRosterEntryView> {
    return this.transactions.run(async (session) => {
      const { leagueId, input } = proposal;
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const tournament = await this.tournaments.lockOpenTournament(leagueId, proposal.tournamentId, session);
      const entry = await this.teamEntries.findRecord(leagueId, tournament.id, proposal.teamEntryId, session);
      // A team entry is always active today (withdrawing a team is not built yet); that task adds the check.
      // The number first: it must answer the same whoever a typed CURP belongs to.
      if (await this.repository.hasActiveNumber(leagueId, entry.id, input.number, session)) {
        throw new AppError(BASEBALL_ERRORS.ROSTER_NUMBER_TAKEN, HttpStatus.CONFLICT);
      }
      const resolved = await this.resolvePlayer(tournament, proposal, session);
      const entries = await this.repository.findByPlayer(leagueId, resolved.player.id, session);
      const violation = findRosterRuleViolation(entries, {
        seasonId: tournament.seasonId,
        tournamentId: tournament.id,
        teamEntryId: entry.id,
        settings: tournament.settings,
      });
      if (violation !== null) throw violationError(violation, proposal.isBoard);
      const created = await this.repository.createProposed(
        {
          leagueId: tournament.leagueId,
          seasonId: tournament.seasonId,
          tournamentId: tournament.id,
          teamEntryId: entry.id,
          teamId: entry.teamId,
          playerId: resolved.player.id,
          number: input.number,
          positions: input.positions,
          linkedByCurp: resolved.source === ROSTER_PLAYER_SOURCES.MATCHED_BY_CURP,
          proposedAt: this.clock.now(),
          proposedBy: proposal.actorId,
        },
        session,
      );
      await this.auditLog.record(
        {
          action: BASEBALL_AUDIT_ACTIONS.ROSTER_ENTRY_PROPOSED,
          ...auditContextFields(proposal.context),
          organizationId: tournament.leagueId,
          entityType: ROSTER_ENTRY_ENTITY_TYPE,
          entityId: created.id,
          changedFields: PROPOSED_FIELDS,
          reason: resolved.source,
        },
        session,
      );
      return {
        ...toView(created, resolved.player, resolved.hasCurp, proposal.isBoard),
        playerSource: resolved.source,
      };
    });
  }

  /**
   * The player of the proposal, in its transaction: the chosen one; for a new one with a CURP, the
   * league's player who has it, or else a new player with that CURP; without a CURP, a new player. An
   * existing or matched player is locked (`lockForRoster`) before its entries are read; a new one needs no
   * lock: no other transaction can see it.
   * The fingerprint and the AAD use the stored ids (canonical lowercase), never the route text.
   */
  private async resolvePlayer(
    tournament: TournamentRecord,
    proposal: ProposalContext,
    session: ClientSession,
  ): Promise<ResolvedPlayer> {
    const { player } = proposal.input;
    const leagueId = tournament.leagueId;
    if (player.kind === 'existing') {
      const found = await this.players.lockForRoster(leagueId, player.playerId, session);
      const withCurp = await this.identities.playerIdsWithCurp(leagueId, [found.id]);
      return { player: found, source: ROSTER_PLAYER_SOURCES.EXISTING, hasCurp: withCurp.has(found.id) };
    }
    if (proposal.curp !== undefined) {
      const matchedId = await this.identities.findPlayerIdByCurp(leagueId, proposal.curp, session);
      if (matchedId !== null) {
        const matched = await this.players.lockForRoster(leagueId, matchedId, session);
        return { player: matched, source: ROSTER_PLAYER_SOURCES.MATCHED_BY_CURP, hasCurp: true };
      }
    }
    const created = await this.players.createInTransaction(leagueId, namesOf(player.player), proposal.context, session);
    const curp = player.player.curp;
    if (proposal.curp !== undefined && curp !== undefined) {
      await this.identities.createForNewPlayer(
        { leagueId: created.leagueId, playerId: created.id },
        proposal.curp,
        curp.noticeVersion,
        proposal.context,
        session,
      );
    }
    return { player: created, source: ROSTER_PLAYER_SOURCES.CREATED, hasCurp: proposal.curp !== undefined };
  }
}

/** The accepted, normalized CURP of a new player (400 with the rule's code otherwise), if it has one. */
function acceptedCurpOf(identities: PlayerIdentityService, input: ProposeRosterEntryInput): string | undefined {
  if (input.player.kind !== 'new') return undefined;
  const { curp } = input.player.player;
  if (curp === undefined) return undefined;
  return identities.acceptCurp({
    curp: curp.value,
    noticeVersion: curp.noticeVersion,
    noticeAccepted: curp.noticeAccepted,
  });
}

function namesOf(player: NewRosterPlayerInput): { firstName: string; lastName: string } {
  return { firstName: player.firstName, lastName: player.lastName };
}

/**
 * Whether a refused proposal could tell something about a player the caller may not know: a typed CURP
 * (whose player answers a rule), or an existing player chosen by someone who is not the board (a hidden
 * player linked by CURP answers "already registered"). The board sees everything, so its proposals of
 * existing players are not probes.
 */
function isProbe(proposal: ProposalContext): boolean {
  return proposal.curp !== undefined || (proposal.input.player.kind === 'existing' && !proposal.isBoard);
}

/** Whether a proposal lost the race to store a new CURP: its identity clashed with another one. */
function isCurpRace(error: unknown): boolean {
  return error instanceof DuplicateKeyError && error.fields.includes('curpHash');
}

/** The 409 of the unique index that was violated; any other error as it is. Never with details. */
function toRosterConflict(error: unknown): unknown {
  if (!(error instanceof DuplicateKeyError)) return error;
  if (error.fields.includes('curpHash')) return new AppError(BASEBALL_ERRORS.PLAYER_CURP_TAKEN, HttpStatus.CONFLICT);
  if (error.fields.includes('number')) return new AppError(BASEBALL_ERRORS.ROSTER_NUMBER_TAKEN, HttpStatus.CONFLICT);
  if (error.fields.includes('playerId')) {
    return new AppError(BASEBALL_ERRORS.ROSTER_PLAYER_ALREADY_REGISTERED, HttpStatus.CONFLICT);
  }
  return error;
}

/**
 * The 409 of a broken rule. Only the board learns which entry the player already has (rules: a manager
 * only sees "already registered").
 */
function violationError(violation: RosterRuleViolation, isBoard: boolean): AppError {
  switch (violation.rule) {
    case 'alreadyRegistered': {
      const details: RosterPlayerRegisteredDetails = { teamEntryId: violation.entry.teamEntryId };
      return new AppError(
        BASEBALL_ERRORS.ROSTER_PLAYER_ALREADY_REGISTERED,
        HttpStatus.CONFLICT,
        isBoard ? details : undefined,
      );
    }
    case 'transferLimit':
      return new AppError(BASEBALL_ERRORS.ROSTER_TRANSFER_LIMIT_REACHED, HttpStatus.CONFLICT);
    case 'oneCategoryPerSeason':
      return new AppError(BASEBALL_ERRORS.ROSTER_ONE_CATEGORY_PER_SEASON, HttpStatus.CONFLICT);
  }
}

/**
 * The entry with its player. Players are never deleted and the entry was written with a player of the
 * same league, so a missing one is a broken invariant (500), not a client error. For anyone but the board
 * (`isBoard`), an entry that hides its player (`isRosterPlayerHidden`, the same rule as the manager's
 * access, `NAMED_TO_MANAGERS`) has no player, and no entry carries the reason of a CURP exception.
 */
function toView(
  entry: RosterEntryRecord,
  player: PlayerRecord | undefined,
  hasCurp: boolean,
  isBoard: boolean,
): RosterEntryView {
  if (player === undefined) throw new Error('A roster entry points to a missing player');
  const { curpExceptionReason, ...rest } = entry;
  const base = isBoard && curpExceptionReason !== undefined ? { ...rest, curpExceptionReason } : rest;
  if (!isBoard && isRosterPlayerHidden(entry)) {
    return { ...base, playerId: null, player: null };
  }
  return {
    ...base,
    player: { id: player.id, firstName: player.firstName, lastName: player.lastName, hasCurp },
  };
}

function rosterEntryNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.ROSTER_ENTRY_NOT_FOUND, HttpStatus.NOT_FOUND);
}

/** The status a change needs: a decision takes a `proposed` entry, a release an `approved` one. */
function statusBefore(input: ChangeRosterEntryStatusInput): RosterEntryStatus {
  return input.status === ROSTER_STATUS_CHANGES.RELEASED
    ? ROSTER_ENTRY_STATUSES.APPROVED
    : ROSTER_ENTRY_STATUSES.PROPOSED;
}

/**
 * The audit entry of a status change: the changed fields and, for an approval, whether a CURP exception
 * was used. Never the text of a reason.
 */
function statusChangeAudit(
  entry: RosterEntryRecord,
  data: RosterStatusChangeData,
  context: AuditContext,
): AuditLogEntry {
  const base = {
    ...auditContextFields(context),
    organizationId: entry.leagueId,
    entityType: ROSTER_ENTRY_ENTITY_TYPE,
    entityId: entry.id,
  };
  switch (data.status) {
    case ROSTER_STATUS_CHANGES.APPROVED: {
      const exception = data.curpExceptionReason !== undefined;
      return {
        ...base,
        action: BASEBALL_AUDIT_ACTIONS.ROSTER_ENTRY_APPROVED,
        changedFields: ['status', 'from', ...(exception ? ['curpExceptionReason'] : [])],
        reason: exception ? APPROVAL_REASONS.CURP_EXCEPTION : APPROVAL_REASONS.WITH_CURP,
      };
    }
    case ROSTER_STATUS_CHANGES.REJECTED:
      return { ...base, action: BASEBALL_AUDIT_ACTIONS.ROSTER_ENTRY_REJECTED, changedFields: ['status', 'reason'] };
    case ROSTER_STATUS_CHANGES.RELEASED:
      return {
        ...base,
        action: BASEBALL_AUDIT_ACTIONS.ROSTER_ENTRY_RELEASED,
        changedFields: ['status', 'reason', 'to'],
      };
  }
}
