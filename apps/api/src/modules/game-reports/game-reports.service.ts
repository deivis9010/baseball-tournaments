import {
  canTransition,
  GAME_REPORT_STATUSES,
  GAME_RESULT_TRANSITIONS,
  GAME_STATUSES,
  type GameParticipantInvalidDetails,
  type GameParticipantsInvalidDetails,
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
import { type AuditContext, auditContextFields } from '../../core/audit-log/audit-actor';
import { AuditLogService } from '../../core/audit-log/audit-log.service';
import { TransactionRunner } from '../../core/database/transaction-runner';
import { OrganizationsService } from '../../core/organizations/organizations.service';
import { AppearancesService } from '../appearances/appearances.service';
import { APPEARANCE_TYPES } from '../appearances/appearances.types';
import { GAME_ENTITY_TYPE, GamesService } from '../games/games.service';
import type { GamePublishedResultRecord, GameRecord } from '../games/games.types';
import { BASEBALL_AUDIT_ACTIONS } from '../league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../league/baseball-errors';
import { LeagueContextService } from '../league/league-context.service';
import { PlayersService } from '../players/players.service';
import type { PlayerRecord } from '../players/players.types';
import { RostersService } from '../rosters/rosters.service';
import type { RosterEntryRecord } from '../rosters/rosters.types';
import { TournamentsService } from '../tournaments/tournaments.service';
import type { TournamentRecord } from '../tournaments/tournaments.types';
import { GameReportsRepository } from './game-reports.repository';
import type {
  ApproveGameReportInput,
  CorrectGameReportInput,
  GameParticipantsCaller,
  GameParticipantsView,
  GameReportCaller,
  GameReportParticipantRecord,
  GameReportRecord,
  GameReportView,
  GameReportSubmissionView,
  ReturnGameReportInput,
  SaveGameReportDraftInput,
  SubmitGameReportInput,
} from './game-reports.types';
import {
  correctedFields,
  findIneligibleParticipant,
  findRepeatedPlayer,
  findReportRuleViolation,
  mayPlayOn,
  type ReportRuleInput,
  type ReportRuleViolation,
  winnerOf,
} from './report-rules';

/** `entityType` of the audit log entries this service writes. */
const GAME_REPORT_ENTITY_TYPE = 'gameReport';

/** The fields a submission sets on the report, for `changedFields` (never values). */
const SUBMITTED_FIELDS = ['status', 'version', 'submittedBy', 'submittedAt'] as const;

/** The fields a return sets on the report (the comment's name, never its text). */
const RETURNED_FIELDS = ['status', 'reviewComment'] as const;

/** The fields a publication sets on the game. */
const PUBLISHED_FIELDS = ['status', 'result'] as const;

/** `reason` of `game.published` when the board member who approves is the one who submitted. */
const SELF_APPROVED_REASON = 'selfApproved';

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
 * Submitting it (`submit`), in one transaction, tournament then game (each step stops at its error):
 *
 * 1. The DTO (400 VALIDATION_FAILED: `gameRevision` and `reportRevision` integers).
 * 2. to 4. As when saving: the league, `lockOpenTournament`, the game (404), the assigned scorer (403).
 * 5. The game's revision (409 GAME_REVISION_CONFLICT), before its status, as for a game change.
 * 6. The game is `scheduled` or `returned`, the sources of `submitted` in `GAME_RESULT_TRANSITIONS`
 *    (409 GAME_NOT_CAPTURABLE, the same code as saving: already submitted is "no longer capturable"), and
 *    its date has arrived (409 GAME_NOT_STARTED).
 * 7. The draft exists (404 GAME_REPORT_NOT_FOUND) at `reportRevision` (409 GAME_REPORT_REVISION_CONFLICT).
 * 8. Every rule of a save again on the stored draft (steps 7 and 8 above): the roster or the tournament's
 *    tiebreak may have changed since it was saved, with the same codes.
 * 9. The draft becomes version N (the highest version of the game + 1; the unique version index backs it),
 *    `submitted`, with `submittedBy`, `submittedAt` and the winner on the result; no draft remains. The
 *    game moves to `submitted` (`GamesService.markResultSubmitted`: next revision, a history item). Then
 *    `gameReport.submitted` is audited with the field names only. Any failure rolls all of it back.
 *
 * The board's review (`returnReport`, `approve`; `@OrganizationAdmin`: the board or a super admin), in
 * one transaction, tournament then game (each step stops at its error):
 *
 * 1. The DTO (400 VALIDATION_FAILED: both revisions integers, a return's comment at most 500 characters).
 * 2. The league (404), `lockOpenTournament` (404 TOURNAMENT_NOT_FOUND, 409 TOURNAMENT_CLOSED), the game
 *    (404 GAME_NOT_FOUND), its revision (409 GAME_REVISION_CONFLICT), then its move along
 *    `GAME_RESULT_TRANSITIONS`: only a `submitted` game is returned or published (409
 *    GAME_STATUS_TRANSITION_INVALID otherwise).
 * 3. The latest version is `submitted` (404 GAME_REPORT_NOT_FOUND otherwise, a broken invariant) at
 *    `reportRevision` (409 GAME_REPORT_REVISION_CONFLICT).
 * 4. A return: the comment (400 GAME_REASON_REQUIRED when empty, as a game's reason); the version becomes
 *    `returned` with `reviewComment`, the game `returned` (`GamesService.markResultReturned`: next revision,
 *    a history item with the code `resultReturned`, never the comment), and `gameReport.returned` is
 *    audited with the field names only.
 * 5. An approval: every rule of a save again on the version, on the roster and the tournament as they are
 *    now (the same codes: GAME_RESULT_TIED, GAME_PARTICIPANTS_INVALID, GAME_TIEBREAK_NOT_ALLOWED,
 *    GAME_PARTICIPANT_INVALID). The version becomes `approved` (`approvedBy`, `approvedAt`), one
 *    `scoresheet` appearance per participant is inserted (the unique `{leagueId, gameId, playerId}` index
 *    backs it), the game gets its `result` (the score, the winner by runs or coin toss, the version and
 *    when) and moves to `published` (history code `resultPublished`), and `game.published` is audited; its
 *    `reason` is `selfApproved` when the approver is the account that submitted (allowed, and visible).
 *
 * Any failure rolls all of it back. Two reviews at once are serialized by the tournament lock: the second
 * sees the game's new revision (409 GAME_REVISION_CONFLICT).
 *
 * The board's correction of a published result (`correct`; `@OrganizationAdmin`), in one transaction,
 * tournament then game (each step stops at its error):
 *
 * 1. The DTO (400 VALIDATION_FAILED: the draft's shapes, `gameRevision` an integer, the reason at most 300
 *    characters).
 * 2. The league (404), `lockUncancelledTournament` (404 TOURNAMENT_NOT_FOUND; 409 TOURNAMENT_CLOSED only
 *    for a `cancelled` tournament: a `finished` one still takes corrections), the game (404), its revision
 *    (409 GAME_REVISION_CONFLICT), the game `published` (409 GAME_STATUS_TRANSITION_INVALID, as a review of
 *    a game in another status), the reason (400 GAME_REASON_REQUIRED when empty), and the latest version
 *    `approved` (404 GAME_REPORT_NOT_FOUND otherwise, a broken invariant).
 * 3. Every rule of a save on the corrected report, on the roster and the tournament as they are now (the
 *    same codes), then something changes: the score, the innings, the coin toss or the participants (400
 *    GAME_CORRECTION_UNCHANGED otherwise).
 * 4. The writes: the approved version becomes `superseded`; the correction is stored as the next version,
 *    `approved`, with the reason and the board as its author and approver; the game's appearances are
 *    replaced by one `scoresheet` appearance per new participant; the game keeps `published` with the new
 *    `result` (`GamesService.markResultCorrected`: a `result` history item `5-3` → `6-3` with the code
 *    `resultCorrected`, the next revision); and `game.resultCorrected` is audited with the parts that
 *    changed (`result`, `participants`), never the reason. Any failure rolls all of it back.
 *
 * The participants of a published game (`findParticipants`): the game (404), then the board, a super
 * admin, a scorer of the league or a manager of one of its two teams (403 FORBIDDEN otherwise), then a
 * published game with an approved version (404 GAME_REPORT_NOT_FOUND). Hidden players as on the roster.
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
    private readonly appearances: AppearancesService,
    private readonly transactions: TransactionRunner,
    private readonly auditLog: AuditLogService,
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
      const gameDate = this.assertCapturableToday(game);
      const entries = await this.assertReportRules(input, game, tournament, gameDate, session);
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

  /**
   * Sends the game's draft to the board's review (see the class comment for the order of the checks).
   * The draft becomes the next version, `submitted` and immutable; the game moves to `submitted` with the
   * next revision and a history item; `gameReport.submitted` is recorded. All or nothing.
   */
  async submit(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    input: SubmitGameReportInput,
    caller: GameReportCaller,
    context: AuditContext,
  ): Promise<GameReportSubmissionView> {
    return this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const tournament = await this.tournaments.lockOpenTournament(leagueId, tournamentId, session);
      const game = await this.games.findRecord(leagueId, tournament.id, gameId, session);
      if (!(await this.isAssignedScorer(game, caller.userId, session))) throw forbidden();
      if (game.revision !== input.gameRevision) {
        throw new AppError(BASEBALL_ERRORS.GAME_REVISION_CONFLICT, HttpStatus.CONFLICT);
      }
      const gameDate = this.assertCapturableToday(game);
      const draft = await this.repository.findDraft(game.leagueId, game.id, session);
      if (draft === null) throw reportNotFound();
      if (draft.revision !== input.reportRevision) throw revisionConflict();
      // The roster (or the tournament's tiebreak) may have changed since the draft was saved.
      const entries = await this.assertReportRules(draft, game, tournament, gameDate, session);
      const latest = await this.repository.findLatestVersion(game.leagueId, game.id, session);
      const submitted = await this.repository
        .submitDraft(
          game.leagueId,
          game.id,
          draft.revision,
          {
            version: (latest?.version ?? 0) + 1,
            submittedBy: caller.userId.toLowerCase(),
            submittedAt: this.clock.now(),
            winnerEntryId: winnerOf(draft.result, game),
          },
          session,
        )
        .catch(toRevisionConflict);
      if (submitted === null) throw revisionConflict();
      const updatedGame = await this.games.markResultSubmitted(game, caller.userId.toLowerCase(), session);
      await this.auditLog.record(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_REPORT_SUBMITTED,
          ...auditContextFields(context),
          organizationId: game.leagueId,
          entityType: GAME_REPORT_ENTITY_TYPE,
          entityId: submitted.id,
          changedFields: [...SUBMITTED_FIELDS],
        },
        session,
      );
      return {
        report: await this.viewOf(submitted, entries, caller.isBoard),
        game: { status: updatedGame.status, revision: updatedGame.revision },
      };
    });
  }

  /**
   * The board sends the submitted version back to the scorer with a comment (see the class comment for the
   * order of the checks): the version becomes `returned`, the game `returned` at its next revision, and
   * `gameReport.returned` is recorded. All or nothing.
   */
  async returnReport(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    input: ReturnGameReportInput,
    caller: GameReportCaller,
    context: AuditContext,
  ): Promise<GameReportSubmissionView> {
    return this.transactions.run(async (session) => {
      const { game, report } = await this.openReview(
        leagueId,
        tournamentId,
        gameId,
        input,
        GAME_STATUSES.RETURNED,
        session,
      );
      const { comment } = input;
      if (comment === undefined) throw new AppError(BASEBALL_ERRORS.GAME_REASON_REQUIRED, HttpStatus.BAD_REQUEST);
      const returned = await this.repository.returnVersion(
        game.leagueId,
        game.id,
        versionOf(report),
        report.revision,
        comment,
        session,
      );
      if (returned === null) throw revisionConflict();
      const updatedGame = await this.games.markResultReturned(game, caller.userId.toLowerCase(), session);
      await this.auditLog.record(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_REPORT_RETURNED,
          ...auditContextFields(context),
          organizationId: game.leagueId,
          entityType: GAME_REPORT_ENTITY_TYPE,
          entityId: returned.id,
          changedFields: [...RETURNED_FIELDS],
        },
        session,
      );
      const entries = await this.rosters.findInTeamEntries(
        game.leagueId,
        [game.homeEntryId, game.awayEntryId],
        session,
      );
      return {
        report: await this.viewOf(returned, entries, caller.isBoard),
        game: { status: updatedGame.status, revision: updatedGame.revision },
      };
    });
  }

  /**
   * The board approves the submitted version and publishes the game's result (see the class comment for the
   * order of the checks): the version becomes `approved`, each participant gets an appearance, the game
   * gets its result and moves to `published`, and `game.published` is recorded. All or nothing.
   */
  async approve(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    input: ApproveGameReportInput,
    caller: GameReportCaller,
    context: AuditContext,
  ): Promise<GameReportSubmissionView> {
    return this.transactions.run(async (session) => {
      const { tournament, game, report } = await this.openReview(
        leagueId,
        tournamentId,
        gameId,
        input,
        GAME_STATUSES.PUBLISHED,
        session,
      );
      const gameDate = leagueDateTimeOf(game.startsAt).date;
      // The roster (or the tournament's tiebreak) may have changed since the submission.
      const entries = await this.assertReportRules(report, game, tournament, gameDate, session);
      const approverId = caller.userId.toLowerCase();
      const now = this.clock.now();
      const approved = await this.repository.approveVersion(
        game.leagueId,
        game.id,
        versionOf(report),
        report.revision,
        { approvedBy: approverId, approvedAt: now },
        session,
      );
      if (approved === null) throw revisionConflict();
      await this.appearances
        .recordForGame(
          approved.participants.map((participant) => ({
            leagueId: game.leagueId,
            tournamentId: game.tournamentId,
            gameId: game.id,
            reportId: approved.id,
            teamEntryId: participant.teamEntryId,
            rosterEntryId: participant.rosterEntryId,
            playerId: participant.playerId,
            number: participant.number,
            type: APPEARANCE_TYPES.SCORESHEET,
            gameDate,
          })),
          session,
        )
        .catch(toRevisionConflict);
      const updatedGame = await this.games.markResultPublished(
        game,
        publishedResultOf(approved, game, now),
        approverId,
        session,
      );
      await this.auditLog.record(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_PUBLISHED,
          ...auditContextFields(context),
          organizationId: game.leagueId,
          entityType: GAME_ENTITY_TYPE,
          entityId: game.id,
          changedFields: [...PUBLISHED_FIELDS],
          ...(approved.submittedBy === approverId ? { reason: SELF_APPROVED_REASON } : {}),
        },
        session,
      );
      return {
        report: await this.viewOf(approved, entries, caller.isBoard),
        game: { status: updatedGame.status, revision: updatedGame.revision },
      };
    });
  }

  /**
   * The board corrects the published result of a game (see the class comment for the order of the checks):
   * the approved version becomes `superseded`, the correction is the next version, `approved`, the
   * appearances and the game's result are replaced, and `game.resultCorrected` is recorded. All or nothing.
   */
  async correct(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    input: CorrectGameReportInput,
    caller: GameReportCaller,
    context: AuditContext,
  ): Promise<GameReportSubmissionView> {
    return this.transactions.run(async (session) => {
      await this.leagueContext.assertLeagueExists(leagueId, session);
      const tournament = await this.tournaments.lockUncancelledTournament(leagueId, tournamentId, session);
      const game = await this.games.findRecord(leagueId, tournament.id, gameId, session);
      if (game.revision !== input.gameRevision) {
        throw new AppError(BASEBALL_ERRORS.GAME_REVISION_CONFLICT, HttpStatus.CONFLICT);
      }
      if (game.status !== GAME_STATUSES.PUBLISHED) {
        throw new AppError(BASEBALL_ERRORS.GAME_STATUS_TRANSITION_INVALID, HttpStatus.CONFLICT);
      }
      const { reason } = input;
      if (reason === undefined) throw new AppError(BASEBALL_ERRORS.GAME_REASON_REQUIRED, HttpStatus.BAD_REQUEST);
      const previous = await this.repository.findLatestVersion(game.leagueId, game.id, session);
      // A published game always has its approved version as the latest; anything else is a broken invariant.
      if (previous?.status !== GAME_REPORT_STATUSES.APPROVED) throw reportNotFound();
      const gameDate = leagueDateTimeOf(game.startsAt).date;
      const entries = await this.assertReportRules(input, game, tournament, gameDate, session);
      const participants = participantRecordsOf(input, entries);
      const changed = correctedFields(previous, { result: input.result, participants });
      if (changed.length === 0) {
        throw new AppError(BASEBALL_ERRORS.GAME_CORRECTION_UNCHANGED, HttpStatus.BAD_REQUEST);
      }
      const boardId = caller.userId.toLowerCase();
      const now = this.clock.now();
      const superseded = await this.repository.supersedeVersion(
        game.leagueId,
        game.id,
        versionOf(previous),
        previous.revision,
        session,
      );
      if (superseded === null) throw revisionConflict();
      const corrected = await this.repository
        .createCorrection(
          { leagueId: game.leagueId, tournamentId: game.tournamentId, gameId: game.id },
          {
            version: versionOf(previous) + 1,
            result: { ...input.result, winnerEntryId: winnerOf(input.result, game) },
            participants,
            correctionReason: reason,
            correctedBy: boardId,
            correctedAt: now,
          },
          session,
        )
        .catch(toRevisionConflict);
      await this.appearances
        .replaceForGame(
          game.leagueId,
          game.id,
          corrected.participants.map((participant) => ({
            leagueId: game.leagueId,
            tournamentId: game.tournamentId,
            gameId: game.id,
            reportId: corrected.id,
            teamEntryId: participant.teamEntryId,
            rosterEntryId: participant.rosterEntryId,
            playerId: participant.playerId,
            number: participant.number,
            type: APPEARANCE_TYPES.SCORESHEET,
            gameDate,
          })),
          session,
        )
        .catch(toRevisionConflict);
      const updatedGame = await this.games.markResultCorrected(
        game,
        publishedResultOf(corrected, game, now),
        boardId,
        session,
      );
      await this.auditLog.record(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_RESULT_CORRECTED,
          ...auditContextFields(context),
          organizationId: game.leagueId,
          entityType: GAME_ENTITY_TYPE,
          entityId: game.id,
          changedFields: changed,
        },
        session,
      );
      return {
        report: await this.viewOf(corrected, entries, caller.isBoard),
        game: { status: updatedGame.status, revision: updatedGame.revision },
      };
    });
  }

  /**
   * Steps 2 and 3 of a review: the league, the tournament lock, the game, its revision, its move to
   * `target` along `GAME_RESULT_TRANSITIONS`, and its latest version, `submitted` at `reportRevision`.
   */
  private async openReview(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    input: SubmitGameReportInput,
    target: typeof GAME_STATUSES.RETURNED | typeof GAME_STATUSES.PUBLISHED,
    session: ClientSession,
  ): Promise<{ readonly tournament: TournamentRecord; readonly game: GameRecord; readonly report: GameReportRecord }> {
    await this.leagueContext.assertLeagueExists(leagueId, session);
    const tournament = await this.tournaments.lockOpenTournament(leagueId, tournamentId, session);
    const game = await this.games.findRecord(leagueId, tournament.id, gameId, session);
    if (game.revision !== input.gameRevision) {
      throw new AppError(BASEBALL_ERRORS.GAME_REVISION_CONFLICT, HttpStatus.CONFLICT);
    }
    if (!canTransition(GAME_RESULT_TRANSITIONS, game.status, target)) {
      throw new AppError(BASEBALL_ERRORS.GAME_STATUS_TRANSITION_INVALID, HttpStatus.CONFLICT);
    }
    const report = await this.repository.findLatestVersion(game.leagueId, game.id, session);
    // A submitted game always has its submitted version; anything else is a broken invariant.
    if (report?.status !== GAME_REPORT_STATUSES.SUBMITTED) throw reportNotFound();
    if (report.revision !== input.reportRevision) throw revisionConflict();
    return { tournament, game, report };
  }

  /**
   * The game's draft, or else its latest version; none → 404 GAME_REPORT_NOT_FOUND. The draft of a
   * returned game carries the board's comment of the returned version it corrects (`reviewComment`), so
   * the scorer keeps reading it after saving.
   */
  async findReport(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    caller: GameReportCaller,
  ): Promise<GameReportView> {
    const game = await this.readableGame(leagueId, tournamentId, gameId, caller);
    const draft = await this.repository.findDraft(game.leagueId, game.id);
    const latest = await this.repository.findLatestVersion(game.leagueId, game.id);
    const report = draft ?? latest;
    if (report === null) throw reportNotFound();
    const entries = await this.rosters.findInTeamEntries(game.leagueId, [game.homeEntryId, game.awayEntryId]);
    const view = await this.viewOf(report, entries, caller.isBoard);
    const returnComment =
      draft !== null && game.status === GAME_STATUSES.RETURNED && latest?.status === GAME_REPORT_STATUSES.RETURNED
        ? latest.reviewComment
        : undefined;
    return returnComment === undefined ? view : { ...view, reviewComment: returnComment };
  }

  /**
   * Who played a published game, from its approved version: for the board, a super admin, a scorer of the
   * league or a manager of one of its teams (403 FORBIDDEN otherwise). A game that is not published →
   * 404 GAME_REPORT_NOT_FOUND. A player linked by CURP and not approved yet is hidden for anyone but the
   * board, as on the roster.
   */
  async findParticipants(
    leagueId: string,
    tournamentId: string,
    gameId: string,
    caller: GameParticipantsCaller,
  ): Promise<GameParticipantsView> {
    const game = await this.games.findById(leagueId, tournamentId, gameId);
    const managesTeam = [game.home.team.id, game.away.team.id].some((teamId) => caller.managedTeamIds.includes(teamId));
    if (!caller.isBoard && !caller.readsEveryTeam && !managesTeam) throw forbidden();
    if (game.status !== GAME_STATUSES.PUBLISHED) throw reportNotFound();
    const approved = await this.repository.findApprovedVersion(game.leagueId, game.id);
    if (approved === null) throw reportNotFound();
    const entries = await this.rosters.findInTeamEntries(game.leagueId, [game.homeEntryId, game.awayEntryId]);
    const view = await this.viewOf(approved, entries, caller.isBoard);
    return { gameId: game.id, participants: view.participants };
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

  /**
   * The game is `scheduled` or `returned` (409 GAME_NOT_CAPTURABLE) and its league date has arrived (409
   * GAME_NOT_STARTED). Returns that date.
   */
  private assertCapturableToday(game: GameRecord): string {
    if (!isGameCapturable(game.status)) {
      throw new AppError(BASEBALL_ERRORS.GAME_NOT_CAPTURABLE, HttpStatus.CONFLICT);
    }
    const gameDate = leagueDateTimeOf(game.startsAt).date;
    if (gameDate > leagueToday(this.clock.now())) {
      throw new AppError(BASEBALL_ERRORS.GAME_NOT_STARTED, HttpStatus.CONFLICT);
    }
    return gameDate;
  }

  /**
   * The rules of a report on the game as it is now: the pure ones (`findReportRuleViolation`, with the
   * tournament's tiebreak) and every participant on its side's roster on `gameDate` (409
   * GAME_PARTICIPANT_INVALID with `details.rosterEntryId`), then no player marked through two entries (400
   * GAME_PARTICIPANTS_INVALID with `details.rosterEntryIds`: a player transferred between the two teams).
   * Returns the roster entries of both sides.
   */
  private async assertReportRules(
    report: ReportRuleInput,
    game: GameRecord,
    tournament: TournamentRecord,
    gameDate: string,
    session: ClientSession,
  ): Promise<RosterEntryRecord[]> {
    const violation = findReportRuleViolation(report, game, tournament.settings.gameTiebreak.method);
    if (violation !== null) throw ruleError(violation);
    const entries = await this.rosters.findInTeamEntries(game.leagueId, [game.homeEntryId, game.awayEntryId], session);
    const ineligible = findIneligibleParticipant(report.participants, entries, gameDate);
    if (ineligible !== null) {
      const details: GameParticipantInvalidDetails = { rosterEntryId: ineligible };
      throw new AppError(BASEBALL_ERRORS.GAME_PARTICIPANT_INVALID, HttpStatus.CONFLICT, details);
    }
    const repeated = findRepeatedPlayer(report.participants, entries);
    if (repeated !== null) {
      const details: GameParticipantsInvalidDetails = { rosterEntryIds: repeated };
      throw new AppError(BASEBALL_ERRORS.GAME_PARTICIPANTS_INVALID, HttpStatus.BAD_REQUEST, details);
    }
    return entries;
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
  input: Pick<SaveGameReportDraftInput, 'participants'>,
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

/** The version number of a submitted report (a version always has one; a draft never reaches a review). */
function versionOf(report: GameReportRecord): number {
  if (report.version === undefined) throw new Error('A submitted report without a version');
  return report.version;
}

/** The result the game publishes: the approved score, the winner by runs or coin toss, the version and when. */
function publishedResultOf(report: GameReportRecord, game: GameRecord, publishedAt: Date): GamePublishedResultRecord {
  const { result } = report;
  return {
    homeRuns: result.homeRuns,
    awayRuns: result.awayRuns,
    inningsPlayed: result.inningsPlayed,
    type: result.type,
    winnerEntryId: winnerOf(result, game),
    ...(result.tiebreak === undefined ? {} : { tiebreak: result.tiebreak }),
    reportId: report.id,
    version: versionOf(report),
    publishedAt,
  };
}

function reportNotFound(): AppError {
  return new AppError(BASEBALL_ERRORS.GAME_REPORT_NOT_FOUND, HttpStatus.NOT_FOUND);
}

function forbidden(): AppError {
  return new AppError(ERROR_CODES.FORBIDDEN, HttpStatus.FORBIDDEN);
}

function revisionConflict(): AppError {
  return new AppError(BASEBALL_ERRORS.GAME_REPORT_REVISION_CONFLICT, HttpStatus.CONFLICT);
}

/**
 * A second first save of the game's draft (the unique draft index), or a player counted twice in a game
 * (the unique appearance index), is a revision conflict: someone else wrote first.
 */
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
