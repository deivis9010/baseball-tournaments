import { GAME_REPORT_STATUSES, type GameResult } from '@baseball-tournaments/contracts/baseball';
import { Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import mongoose, { type ClientSession, type Model, Types } from 'mongoose';
import { toDuplicateKeyError } from '../../common/database/duplicate-key-error';
import type {
  GameReportApproval,
  GameReportCorrection,
  GameReportDraftData,
  GameReportDraftOwner,
  GameReportParticipantRecord,
  GameReportRecord,
  GameReportSubmission,
} from './game-reports.types';
import {
  GameReport,
  type GameReportParticipantFields,
  type GameReportStored,
  type GameResultFields,
} from './schemas/game-report.schema';

/**
 * Queries of the `gameReports` collection. Ids arrive as valid ObjectId strings. It returns plain
 * `GameReportRecord`s, never documents. Writes and the reads a transaction depends on accept an optional
 * `ClientSession`.
 *
 * Scoping (OWASP A01): every query filters by `leagueId` and the game, so a report of another league
 * looks missing.
 *
 * Errors: an update based on an older revision (or of a draft that is gone) → `null`. A second draft of
 * a game → `DuplicateKeyError` (the service answers 409 GAME_REPORT_REVISION_CONFLICT). A Mongoose
 * `ValidationError` propagates as it is (400 VALIDATION_FAILED from the filter).
 */
@Injectable()
export class GameReportsRepository {
  constructor(@InjectModel(GameReport.name) private readonly reportModel: Model<GameReport>) {}

  /** The draft of the game, or `null`. Uses the partial unique `{leagueId, gameId}` index of drafts. */
  async findDraft(leagueId: string, gameId: string, session?: ClientSession): Promise<GameReportRecord | null> {
    const found = await this.reportModel
      .findOne({ leagueId, gameId, status: GAME_REPORT_STATUSES.DRAFT })
      .session(session ?? null)
      .lean<GameReportStored>()
      .exec();
    return found === null ? null : toGameReportRecord(found);
  }

  /**
   * The submitted version of the game with the highest number, or `null`. Uses the partial unique
   * `{leagueId, gameId, version}` index (the query repeats its `$exists` filter); the operator is ours.
   */
  async findLatestVersion(leagueId: string, gameId: string, session?: ClientSession): Promise<GameReportRecord | null> {
    const found = await this.reportModel
      .findOne({ leagueId, gameId, version: mongoose.trusted({ $exists: true }) })
      .sort({ version: -1 })
      .session(session ?? null)
      .lean<GameReportStored>()
      .exec();
    return found === null ? null : toGameReportRecord(found);
  }

  /** Stores the game's draft at its first revision, without a version. */
  async createDraft(
    owner: GameReportDraftOwner,
    data: GameReportDraftData,
    session?: ClientSession,
  ): Promise<GameReportRecord> {
    try {
      const created = await new this.reportModel({
        leagueId: owner.leagueId,
        tournamentId: owner.tournamentId,
        gameId: owner.gameId,
        status: GAME_REPORT_STATUSES.DRAFT,
        result: toResultFields(data.result),
        participants: data.participants.map(toParticipantFields),
      }).save({ session });
      return toGameReportRecord(created.toObject<GameReportStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /**
   * Replaces the score and the participants of the game's draft and adds one to its revision, only when
   * the draft is still at `revision`; otherwise (or when it is gone) it writes nothing and returns `null`.
   */
  async updateDraft(
    leagueId: string,
    gameId: string,
    revision: number,
    data: GameReportDraftData,
    session?: ClientSession,
  ): Promise<GameReportRecord | null> {
    const updated = await this.reportModel
      .findOneAndUpdate(
        { leagueId, gameId, status: GAME_REPORT_STATUSES.DRAFT, revision },
        {
          $set: { result: toResultFields(data.result), participants: data.participants.map(toParticipantFields) },
          $inc: { revision: 1 },
        },
        { returnDocument: 'after', runValidators: true, session: session ?? null },
      )
      .lean<GameReportStored>()
      .exec();
    return updated === null ? null : toGameReportRecord(updated);
  }

  /**
   * Turns the game's draft into the submitted version `submission.version` (with who and when, and the
   * winner on the result), adding one to its revision, only when the draft is still at `revision`;
   * otherwise it writes nothing and returns `null`. No draft remains. A version number already taken →
   * `DuplicateKeyError` (the unique `{leagueId, gameId, version}` index).
   */
  async submitDraft(
    leagueId: string,
    gameId: string,
    revision: number,
    submission: GameReportSubmission,
    session?: ClientSession,
  ): Promise<GameReportRecord | null> {
    try {
      const updated = await this.reportModel
        .findOneAndUpdate(
          { leagueId, gameId, status: GAME_REPORT_STATUSES.DRAFT, revision },
          {
            $set: {
              status: GAME_REPORT_STATUSES.SUBMITTED,
              version: submission.version,
              submittedBy: new Types.ObjectId(submission.submittedBy),
              submittedAt: submission.submittedAt,
              'result.winnerEntryId': new Types.ObjectId(submission.winnerEntryId),
            },
            $inc: { revision: 1 },
          },
          { returnDocument: 'after', runValidators: true, session: session ?? null },
        )
        .lean<GameReportStored>()
        .exec();
      return updated === null ? null : toGameReportRecord(updated);
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /**
   * Returns the submitted version `version` of the game to the scorer with `comment` (status
   * `returned`), adding one to its revision, only while it is still `submitted` at `revision`; otherwise
   * it writes nothing and returns `null`.
   */
  async returnVersion(
    leagueId: string,
    gameId: string,
    version: number,
    revision: number,
    comment: string,
    session?: ClientSession,
  ): Promise<GameReportRecord | null> {
    return this.reviewVersion(
      leagueId,
      gameId,
      version,
      revision,
      { status: GAME_REPORT_STATUSES.RETURNED, reviewComment: comment },
      session,
    );
  }

  /**
   * Approves the submitted version `version` of the game (status `approved`, who and when), adding one to
   * its revision, only while it is still `submitted` at `revision`; otherwise it writes nothing and
   * returns `null`.
   */
  async approveVersion(
    leagueId: string,
    gameId: string,
    version: number,
    revision: number,
    approval: GameReportApproval,
    session?: ClientSession,
  ): Promise<GameReportRecord | null> {
    return this.reviewVersion(
      leagueId,
      gameId,
      version,
      revision,
      {
        status: GAME_REPORT_STATUSES.APPROVED,
        approvedBy: new Types.ObjectId(approval.approvedBy),
        approvedAt: approval.approvedAt,
      },
      session,
    );
  }

  /**
   * Stores the board's correction of the game as version `correction.version`, `approved`, at the first
   * revision, with the board account as `submittedBy` and `approvedBy`. A version number already taken →
   * `DuplicateKeyError` (the unique `{leagueId, gameId, version}` index).
   */
  async createCorrection(
    owner: GameReportDraftOwner,
    correction: GameReportCorrection,
    session?: ClientSession,
  ): Promise<GameReportRecord> {
    const board = new Types.ObjectId(correction.correctedBy);
    try {
      const created = await new this.reportModel({
        leagueId: owner.leagueId,
        tournamentId: owner.tournamentId,
        gameId: owner.gameId,
        version: correction.version,
        status: GAME_REPORT_STATUSES.APPROVED,
        result: toResultFields(correction.result),
        participants: correction.participants.map(toParticipantFields),
        correctionReason: correction.correctionReason,
        submittedBy: board,
        submittedAt: correction.correctedAt,
        approvedBy: board,
        approvedAt: correction.correctedAt,
      }).save({ session });
      return toGameReportRecord(created.toObject<GameReportStored>());
    } catch (error) {
      throw toDuplicateKeyError(error);
    }
  }

  /**
   * Marks the approved version `version` of the game `superseded` (a correction replaced it), adding one to
   * its revision, only while it is still `approved` at `revision`; otherwise it writes nothing and returns
   * `null`.
   */
  async supersedeVersion(
    leagueId: string,
    gameId: string,
    version: number,
    revision: number,
    session?: ClientSession,
  ): Promise<GameReportRecord | null> {
    const updated = await this.reportModel
      .findOneAndUpdate(
        { leagueId, gameId, version, status: GAME_REPORT_STATUSES.APPROVED, revision },
        { $set: { status: GAME_REPORT_STATUSES.SUPERSEDED }, $inc: { revision: 1 } },
        { returnDocument: 'after', runValidators: true, session: session ?? null },
      )
      .lean<GameReportStored>()
      .exec();
    return updated === null ? null : toGameReportRecord(updated);
  }

  /**
   * The approved version of the game with the highest number, or `null`. Uses the
   * `{leagueId, gameId, version}` index (the query repeats its `$exists` filter).
   */
  async findApprovedVersion(leagueId: string, gameId: string): Promise<GameReportRecord | null> {
    const found = await this.reportModel
      .findOne({
        leagueId,
        gameId,
        version: mongoose.trusted({ $exists: true }),
        status: GAME_REPORT_STATUSES.APPROVED,
      })
      .sort({ version: -1 })
      .lean<GameReportStored>()
      .exec();
    return found === null ? null : toGameReportRecord(found);
  }

  /** The conditional update of a review: only a `submitted` version at `revision`. */
  private async reviewVersion(
    leagueId: string,
    gameId: string,
    version: number,
    revision: number,
    fields: Readonly<Record<string, unknown>>,
    session?: ClientSession,
  ): Promise<GameReportRecord | null> {
    const updated = await this.reportModel
      .findOneAndUpdate(
        { leagueId, gameId, version, status: GAME_REPORT_STATUSES.SUBMITTED, revision },
        { $set: { ...fields }, $inc: { revision: 1 } },
        { returnDocument: 'after', runValidators: true, session: session ?? null },
      )
      .lean<GameReportStored>()
      .exec();
    return updated === null ? null : toGameReportRecord(updated);
  }
}

/** The plain shape written for `result` (the schema class describes it; this is the value). */
interface StoredResult {
  readonly homeRuns: number;
  readonly awayRuns: number;
  readonly inningsPlayed: number;
  readonly type: GameResultFields['type'];
  readonly tiebreak?: { readonly method: 'coinToss'; readonly winnerEntryId: Types.ObjectId };
  readonly winnerEntryId?: Types.ObjectId;
}

/** The plain shape written for one participant. */
type StoredParticipant = Readonly<
  Pick<GameReportParticipantFields, 'teamEntryId' | 'rosterEntryId' | 'playerId' | 'number'>
> & {
  readonly sheetNumber?: string;
};

/** The stored form of a result: ids as ObjectIds, absent fields left out. */
function toResultFields(result: GameResult): StoredResult {
  return {
    homeRuns: result.homeRuns,
    awayRuns: result.awayRuns,
    inningsPlayed: result.inningsPlayed,
    type: result.type,
    ...(result.tiebreak === undefined
      ? {}
      : {
          tiebreak: {
            method: result.tiebreak.method,
            winnerEntryId: new Types.ObjectId(result.tiebreak.winnerEntryId),
          },
        }),
    ...(result.winnerEntryId === undefined ? {} : { winnerEntryId: new Types.ObjectId(result.winnerEntryId) }),
  };
}

function toParticipantFields(participant: GameReportParticipantRecord): StoredParticipant {
  return {
    teamEntryId: new Types.ObjectId(participant.teamEntryId),
    rosterEntryId: new Types.ObjectId(participant.rosterEntryId),
    playerId: new Types.ObjectId(participant.playerId),
    number: participant.number,
    ...(participant.sheetNumber === undefined ? {} : { sheetNumber: participant.sheetNumber }),
  };
}

function toResult(stored: GameResultFields): GameResult {
  return {
    homeRuns: stored.homeRuns,
    awayRuns: stored.awayRuns,
    inningsPlayed: stored.inningsPlayed,
    type: stored.type,
    ...(stored.tiebreak === undefined
      ? {}
      : { tiebreak: { method: stored.tiebreak.method, winnerEntryId: stored.tiebreak.winnerEntryId.toHexString() } }),
    ...(stored.winnerEntryId === undefined ? {} : { winnerEntryId: stored.winnerEntryId.toHexString() }),
  };
}

/** Copies only the known fields, so no internal key (`_id`...) leaves the repository. */
function toGameReportRecord(stored: GameReportStored): GameReportRecord {
  return {
    id: stored._id.toHexString(),
    leagueId: stored.leagueId.toHexString(),
    tournamentId: stored.tournamentId.toHexString(),
    gameId: stored.gameId.toHexString(),
    ...(stored.version === undefined ? {} : { version: stored.version }),
    source: stored.source,
    level: stored.level,
    status: stored.status,
    result: toResult(stored.result),
    participants: stored.participants.map((participant) => ({
      teamEntryId: participant.teamEntryId.toHexString(),
      rosterEntryId: participant.rosterEntryId.toHexString(),
      playerId: participant.playerId.toHexString(),
      number: participant.number,
      ...(participant.sheetNumber === undefined ? {} : { sheetNumber: participant.sheetNumber }),
    })),
    ...(stored.submittedBy === undefined ? {} : { submittedBy: stored.submittedBy.toHexString() }),
    ...(stored.submittedAt === undefined ? {} : { submittedAt: stored.submittedAt }),
    ...(stored.reviewComment === undefined ? {} : { reviewComment: stored.reviewComment }),
    ...(stored.correctionReason === undefined ? {} : { correctionReason: stored.correctionReason }),
    ...(stored.approvedBy === undefined ? {} : { approvedBy: stored.approvedBy.toHexString() }),
    ...(stored.approvedAt === undefined ? {} : { approvedAt: stored.approvedAt }),
    revision: stored.revision,
    createdAt: stored.createdAt,
    updatedAt: stored.updatedAt,
  };
}
