import {
  isValidRosterNumber,
  ROSTER_ENTRY_STATUSES,
  ROSTER_PLAYER_SOURCES,
  type RosterPlayerRegisteredDetails,
  type RosterPlayerSource,
} from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import type { PageRequest } from '../../common/database/page';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../common/time/clock';
import { type AuditContext, auditContextFields } from '../../core/audit-log/audit-actor';
import { AuditLogService } from '../../core/audit-log/audit-log.service';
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
import type { TeamEntryRecord } from '../team-entries/team-entries.types';
import { TournamentsService } from '../tournaments/tournaments.service';
import type { TournamentRecord } from '../tournaments/tournaments.types';
import { findRosterRuleViolation, type RosterRuleViolation } from './roster-rules';
import { RostersRepository } from './rosters.repository';
import type {
  NewRosterPlayerInput,
  ProposedRosterEntryView,
  ProposeRosterEntryInput,
  RosterEntryRecord,
  RosterEntryView,
} from './rosters.types';

/** `entityType` of the audit log entries this service writes. */
export const ROSTER_ENTRY_ENTITY_TYPE = 'rosterEntry';

/** `entityType` of a rejected proposal's entry: no roster entry exists, so it names the team entry. */
export const TEAM_ENTRY_ENTITY_TYPE = 'teamEntry';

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
 * Access (OWASP A01): the route lets the board and managers propose, and the board, scorers and managers
 * read; this service narrows a manager to its own teams (`TeamAccessService`): another team's entry → 403
 * FORBIDDEN. Every query filters by the league of the route, so an entry or tournament of another league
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
 * same league, so a missing one is a broken invariant (500), not a client error. An entry linked by CURP
 * and not approved yet hides its player from anyone but the board (`isBoard`).
 */
function toView(
  entry: RosterEntryRecord,
  player: PlayerRecord | undefined,
  hasCurp: boolean,
  isBoard: boolean,
): RosterEntryView {
  if (player === undefined) throw new Error('A roster entry points to a missing player');
  if (!isBoard && entry.linkedByCurp && entry.status !== ROSTER_ENTRY_STATUSES.APPROVED) {
    return { ...entry, playerId: null, player: null };
  }
  return {
    ...entry,
    player: { id: player.id, firstName: player.firstName, lastName: player.lastName, hasCurp },
  };
}
