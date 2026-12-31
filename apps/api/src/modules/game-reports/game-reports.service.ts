import {
  type GameParticipantInvalidDetails,
  type GameReportPlayer,
  type GameReportRosterPlayer,
  type GameReportRosterResponse,
  isGameCapturable,
  isRosterPlayerHidden,
  LEAGUE_ROLES,
  leagueDateTimeOf,
  leagueToday,
} from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { HttpStatus, Injectable } from '@nestjs/common';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../common/database/duplicate-key-error';
import { AppError } from '../../common/errors/app-error';
import { Clock } from '../../common/time/clock';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { OrganizationsService } from '../../core/organizations/organizations.service';
import { GamesService } from '../games/games.service';
import type { GameRecord } from '../games/games.types';
import { BASEBALL_ERRORS } from '../league/baseball-errors';
import { LeagueContextService } from '../league/league-context.service';
import { PlayersService } from '../players/players.service';
import type { PlayerRecord } from '../players/players.types';
import { RostersService } from '../rosters/rosters.service';
import type { RosterEntryRecord } from '../rosters/rosters.types';
import { TournamentsService } from '../tournaments/tournaments.service';
import { GameReportsRepository } from './game-reports.repository';
import type {
  GameReportCaller,
  GameReportParticipantRecord,
  GameReportRecord,
  GameReportView,
  SaveGameReportDraftInput,
} from './game-reports.types';
import {
  findIneligibleParticipant,
  findReportRuleViolation,
  mayPlayOn,
  type ReportRuleViolation,
} from './report-rules';

/**
 * The result capture of a game (`docs/domain/rules.md`, result capture): the assigned scorer saves one
 * draft per game, and the board and that scorer read it with the roster to pick from. It takes plain
 * inputs, string ids and the caller, returns views and throws `AppError` with a code.
 *
 * Every method takes the league of the route and the tournament first and passes both to every query,
 * so a tournament or game of another league is the same 404 as a missing one.
 *
 * Saving the draft (`saveDraft`), in one transaction and in this order (each step stops at its error):
 *
 * 1. The DTO (400 VALIDATION_FAILED: shapes, runs 0–99, innings 1–20, a result type other than `regular`).
 * 2. The league (404 ORGANIZATION_NOT_FOUND), then `lockOpenTournament` (404 TOURNAMENT_NOT_FOUND, 409
 *    TOURNAMENT_CLOSED). The lock serializes the save with every game write of the tournament (an edit, a
 *    cancellation, a roster change), so the game and the roster read below cannot change before it commits.
 * 3. The game (404 GAME_NOT_FOUND).
 * 4. The caller is the game's `scorerId` and still holds an active `scorer` membership of the league
 *    (`hasActiveMembership`), otherwise 403 FORBIDDEN: a stale scorer (role removed, still assigned) and
 *    a super admin who is not the scorer are refused.
 * 5. The draft's revision (409 GAME_REPORT_REVISION_CONFLICT): the one sent must be the stored draft's,
 *    or `0` when there is none. Checked before the status, as for a game: a stale screen reloads.
 * 6. The game is `scheduled` or `returned` (409 GAME_NOT_CAPTURABLE), and its league date has arrived
 *    (`leagueToday` of the clock; 409 GAME_NOT_STARTED).
 * 7. The pure rules of `report-rules.ts`: 400 VALIDATION_FAILED (a tiebreak without a tie), 400
 *    GAME_RESULT_TIED, 400 GAME_PARTICIPANTS_INVALID, 409 GAME_TIEBREAK_NOT_ALLOWED (the tournament's
 *    `gameTiebreak.method` is `extraInnings`).
 * 8. Each participant is a roster entry of its side that may play on the game's date (409
 *    GAME_PARTICIPANT_INVALID with `details.rosterEntryId`). The player and the team number are copied
 *    from the entry, never taken from the client.
 * 9. The write: a new draft at revision 1, or the stored one replaced at the next revision. A draft
 *    changed in between, or a second first save (the unique draft index), → 409
 *    GAME_REPORT_REVISION_CONFLICT. No audit entry: a draft is work in progress; the submission is audited.
 *
 * The draft belongs to the game, not to the person: a scorer assigned later finds and continues it.
 *
 * Reading (`findReport`, `findRoster`): the tournament (404), the game (404), then the board (or a super
 * admin) or the assigned scorer with an active membership; anyone else of the league → 403 FORBIDDEN.
 * For anyone but the board, a player linked by CURP and not approved yet is hidden (`player: null`), as on
 * the roster (`isRosterPlayerHidden`).
 */
@Injectable()
export class GameReportsService {
  constructor(
    private readonly repository: GameReportsRepository,
    private readonly leagueContext: LeagueContextService,
    private readonly tournaments: TournamentsService,
    private readonly games: GamesService,
    private readonly rosters: RostersService,
    private readonly players: PlayersService,
    private readonly organizations: OrganizationsService,
    private readonly transactions: TransactionRunner,
    private readonly clock: Clock,
  ) {}

  /** Creates or replaces the game's draft (see the class comment for the order of the checks). */
  async saveDraft(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    input: SaveGameReportDraftInput,
    caller: GameReportCaller,
  ): Promise<GameReportView> {
    return this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const tournament = await this.tournaments.lockOpenTournament(leagueId, tournamentId, session);
      const game = await this.games.findRecord(leagueId, tournament.id, gameId, session);
      if (!(await this.isAssignedScorer(game, caller.userId, session))) throw forbidden();
      const draft = await this.repository.findDraft(game.leagueId, game.id, session);
      if ((draft?.revision ?? 0) !== input.revision) throw revisionConflict();
      if (!isGameCapturable(game.status)) {
        throw new AppError(BASEBALL_ERRORS.GAME_NOT_CAPTURABLE, HttpStatus.CONFLICT);
      }
      const gameDate = leagueDateTimeOf(game.startsAt).date;
      if (gameDate > leagueToday(this.clock.now())) {
        throw new AppError(BASEBALL_ERRORS.GAME_NOT_STARTED, HttpStatus.CONFLICT);
      }
      const violation = findReportRuleViolation(input, game, tournament.settings.gameTiebreak.method);
      if (violation !== null) throw ruleError(violation);
      const entries = await this.rosters.findInTeamEntries(
        game.leagueId,
        [game.homeEntryId, game.awayEntryId],
        session,
      );
      const ineligible = findIneligibleParticipant(input.participants, entries, gameDate);
      if (ineligible !== null) {
        const details: GameParticipantInvalidDetails = { rosterEntryId: ineligible };
        throw new AppError(BASEBALL_ERRORS.GAME_PARTICIPANT_INVALID, HttpStatus.CONFLICT, details);
      }
      const data = { result: input.result, participants: participantRecordsOf(input, entries) };
      const saved =
        draft === null
          ? await this.repository
              .createDraft({ leagueId: game.leagueId, tournamentId: game.tournamentId, gameId: game.id }, data, session)
              .catch(toRevisionConflict)
          : await this.repository.updateDraft(game.leagueId, game.id, draft.revision, data, session);
      if (saved === null) throw revisionConflict();
      return this.viewOf(saved, entries, caller.isBoard);
    });
  }

  /** The game's draft, or else its latest version; none → 404 GAME_REPORT_NOT_FOUND. */
  async findReport(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    caller: GameReportCaller,
  ): Promise<GameReportView> {
    const game = await this.readableGame(leagueId, tournamentId, gameId, caller);
    const report =
      (await this.repository.findDraft(game.leagueId, game.id)) ??
      (await this.repository.findLatestVersion(game.leagueId, game.id));
    if (report === null) throw new AppError(BASEBALL_ERRORS.GAME_REPORT_NOT_FOUND, HttpStatus.NOT_FOUND);
    const entries = await this.rosters.findInTeamEntries(game.leagueId, [game.homeEntryId, game.awayEntryId]);
    return this.viewOf(report, entries, caller.isBoard);
  }

  /** The roster entries of each side that may play on the game's date, by number, for the capture form. */
  async findRoster(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    caller: GameReportCaller,
  ): Promise<GameReportRosterResponse> {
    const game = await this.readableGame(leagueId, tournamentId, gameId, caller);
    const gameDate = leagueDateTimeOf(game.startsAt).date;
    const entries = (await this.rosters.findInTeamEntries(game.leagueId, [game.homeEntryId, game.awayEntryId])).filter(
      (entry) => mayPlayOn(entry, gameDate),
    );
    const players = await this.playersOf(
      game.leagueId,
      entries.map(({ playerId }) => playerId),
    );
    const sideOf = (entryId: string): GameReportRosterResponse['home'] => ({
      entryId,
      players: entries
        .filter(({ teamEntryId }) => teamEntryId === entryId)
        .map((entry): GameReportRosterPlayer => ({
          rosterEntryId: entry.id,
          number: entry.number,
          status: entry.status,
          player: namedPlayer(entry, players, caller.isBoard),
        })),
    });
    return { home: sideOf(game.homeEntryId), away: sideOf(game.awayEntryId) };
  }

  /** Steps of a read: the tournament (404), the game (404), then the board or the assigned scorer (403). */
  private async readableGame(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    caller: GameReportCaller,
  ): Promise<GameRecord> {
    const tournament = await this.tournaments.findById(leagueId, tournamentId);
    const game = await this.games.findRecord(leagueId, tournament.id, gameId);
    if (!caller.isBoard && !(await this.isAssignedScorer(game, caller.userId))) throw forbidden();
    return game;
  }

  /** The caller is the game's scorer and still holds an active scorer membership of the league. */
  private async isAssignedScorer(game: GameRecord, userId: string, session?: ClientSession): Promise<boolean> {
    if (game.scorerId !== userId.toLowerCase()) return false;
    return this.organizations.hasActiveMembership(game.leagueId, userId, LEAGUE_ROLES.SCORER, session);
  }

  /** The players of the league among `playerIds`, by id (players are read outside any transaction). */
  private async playersOf(leagueId: string, playerIds: readonly string[]): Promise<Map<string, PlayerRecord>> {
    const unique = [...new Set(playerIds)];
    const found = unique.length === 0 ? [] : await this.players.findByIds(leagueId, unique);
    return new Map(found.map((player) => [player.id, player]));
  }

  /** The report with each participant named, or hidden by the roster's rule for anyone but the board. */
  private async viewOf(
    report: GameReportRecord,
    entries: readonly RosterEntryRecord[],
    isBoard: boolean,
  ): Promise<GameReportView> {
    const entryById = new Map(entries.map((entry) => [entry.id, entry]));
    const players = await this.playersOf(
      report.leagueId,
      report.participants.map(({ playerId }) => playerId),
    );
    return {
      ...report,
      participants: report.participants.map((participant) => {
        const entry = entryById.get(participant.rosterEntryId);
        // Roster entries are never deleted and a participant was checked against its side's roster.
        if (entry === undefined) throw new Error('A report participant points to a missing roster entry');
        return {
          teamEntryId: participant.teamEntryId,
          rosterEntryId: participant.rosterEntryId,
          number: participant.number,
          ...(participant.sheetNumber === undefined ? {} : { sheetNumber: participant.sheetNumber }),
          player: namedPlayer(entry, players, isBoard),
        };
      }),
    };
  }
}

/** The participants to store, with the player and the team number of each roster entry. */
function participantRecordsOf(
  input: SaveGameReportDraftInput,
  entries: readonly RosterEntryRecord[],
): GameReportParticipantRecord[] {
  const entryById = new Map(entries.map((entry) => [entry.id, entry]));
  return input.participants.map((participant) => {
    const entry = entryById.get(participant.rosterEntryId);
    if (entry === undefined) throw new Error('A participant passed the roster check without its entry');
    return {
      teamEntryId: entry.teamEntryId,
      rosterEntryId: entry.id,
      playerId: entry.playerId,
      number: entry.number,
      ...(participant.sheetNumber === undefined ? {} : { sheetNumber: participant.sheetNumber }),
    };
  });
}

/** The player of an entry, or `null` when the caller is not the board and the roster hides it. */
function namedPlayer(
  entry: RosterEntryRecord,
  players: ReadonlyMap<string, PlayerRecord>,
  isBoard: boolean,
): GameReportPlayer | null {
  if (!isBoard && isRosterPlayerHidden(entry)) return null;
  const player = players.get(entry.playerId);
  // Players are never deleted and the entry was written with a player of the league.
  if (player === undefined) throw new Error('A roster entry points to a missing player');
  return { id: player.id, firstName: player.firstName, lastName: player.lastName };
}

function forbidden(): AppError {
  return new AppError(ERROR_CODES.FORBIDDEN, HttpStatus.FORBIDDEN);
}

function revisionConflict(): AppError {
  return new AppError(BASEBALL_ERRORS.GAME_REPORT_REVISION_CONFLICT, HttpStatus.CONFLICT);
}

/** A second first save of the game's draft (the unique draft index) is a revision conflict. */
function toRevisionConflict(error: unknown): never {
  throw error instanceof DuplicateKeyError ? revisionConflict() : error;
}

function ruleError(violation: ReportRuleViolation): AppError {
  switch (violation) {
    case 'tiebreakWithoutTie':
      return new AppError(ERROR_CODES.VALIDATION_FAILED, HttpStatus.BAD_REQUEST, {
        fields: [{ field: 'result.tiebreak', constraints: ['tiebreakWithoutTie'] }],
      });
    case 'tied':
      return new AppError(BASEBALL_ERRORS.GAME_RESULT_TIED, HttpStatus.BAD_REQUEST);
    case 'participantsInvalid':
      return new AppError(BASEBALL_ERRORS.GAME_PARTICIPANTS_INVALID, HttpStatus.BAD_REQUEST);
    case 'tiebreakNotAllowed':
      return new AppError(BASEBALL_ERRORS.GAME_TIEBREAK_NOT_ALLOWED, HttpStatus.CONFLICT);
  }
}
