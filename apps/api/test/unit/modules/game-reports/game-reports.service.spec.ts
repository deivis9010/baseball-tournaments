import {
  DEFAULT_TOURNAMENT_SETTINGS,
  LEAGUE_ROLES,
  TOURNAMENT_STATUSES,
} from '@baseball-tournaments/contracts/baseball';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { AppError } from '../../../../src/common/errors/app-error';
import { Clock } from '../../../../src/common/time/clock';
import type { AuditContext } from '../../../../src/core/audit-log/audit-actor';
import { AuditLogService } from '../../../../src/core/audit-log/audit-log.service';
import type { AuditLogEntry, AuditLogRecord } from '../../../../src/core/audit-log/audit-log.types';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { OrganizationsService } from '../../../../src/core/organizations/organizations.service';
import { AppearancesService } from '../../../../src/modules/appearances/appearances.service';
import {
  CorrectGameReportDto,
  toCorrectGameReportInput,
} from '../../../../src/modules/game-reports/dto/correct-game-report.dto';
import { toGameReportResponse } from '../../../../src/modules/game-reports/dto/game-report-response.dto';
import {
  ReturnGameReportDto,
  toReturnGameReportInput,
} from '../../../../src/modules/game-reports/dto/review-game-report.dto';
import {
  SaveGameReportDraftDto,
  toSaveGameReportDraftInput,
} from '../../../../src/modules/game-reports/dto/save-game-report-draft.dto';
import { GameReportsRepository } from '../../../../src/modules/game-reports/game-reports.repository';
import { GameReportsService } from '../../../../src/modules/game-reports/game-reports.service';
import type {
  CorrectGameReportInput,
  GameParticipantsCaller,
  GameReportCaller,
  GameReportRecord,
  SaveGameReportDraftInput,
} from '../../../../src/modules/game-reports/game-reports.types';
import { GamesService } from '../../../../src/modules/games/games.service';
import type { GameRecord, GameView } from '../../../../src/modules/games/games.types';
import { BASEBALL_AUDIT_ACTIONS } from '../../../../src/modules/league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../../../../src/modules/league/baseball-errors';
import { LeagueContextService } from '../../../../src/modules/league/league-context.service';
import { PlayersService } from '../../../../src/modules/players/players.service';
import type { PlayerRecord } from '../../../../src/modules/players/players.types';
import { RostersService } from '../../../../src/modules/rosters/rosters.service';
import type { RosterEntryRecord } from '../../../../src/modules/rosters/rosters.types';
import { TournamentsService } from '../../../../src/modules/tournaments/tournaments.service';
import type { TournamentRecord } from '../../../../src/modules/tournaments/tournaments.types';
import { FakeClock } from '../../../helpers/fake-clock';

const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const TOURNAMENT_ID = '665f1c2e8a1b2c3d4e5f6a72';
const GAME_ID = '665f1c2e8a1b2c3d4e5f6a73';
const HOME_ID = '665f1c2e8a1b2c3d4e5f6a74';
const AWAY_ID = '665f1c2e8a1b2c3d4e5f6a75';
const SCORER_ID = '665f1c2e8a1b2c3d4e5f6a76';
const OTHER_USER = '665f1c2e8a1b2c3d4e5f6a77';
const AT = new Date('2027-03-01T10:00:00.000Z');
/** Sunday March 7, 2027, 10:00 in Mérida. */
const GAME_START = new Date('2027-03-07T16:00:00.000Z');
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const SCORER: GameReportCaller = { userId: SCORER_ID, isBoard: false };
const BOARD: GameReportCaller = { userId: OTHER_USER, isBoard: true };
const CONTEXT: AuditContext = { actor: { type: 'user', id: SCORER_ID }, requestId: 'req-1' };

function buildTournament(overrides: Partial<TournamentRecord> = {}): TournamentRecord {
  return {
    id: TOURNAMENT_ID,
    leagueId: LEAGUE_ID,
    seasonId: '665f1c2e8a1b2c3d4e5f6a78',
    categoryId: '665f1c2e8a1b2c3d4e5f6a79',
    name: 'Fake Tournament',
    slug: 'fake-tournament',
    sport: 'baseball',
    status: TOURNAMENT_STATUSES.ACTIVE,
    startsOn: '2027-03-01',
    endsOn: '2027-07-31',
    settings: DEFAULT_TOURNAMENT_SETTINGS,
    changeHistory: [],
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

function buildGame(overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    id: GAME_ID,
    leagueId: LEAGUE_ID,
    tournamentId: TOURNAMENT_ID,
    homeEntryId: HOME_ID,
    awayEntryId: AWAY_ID,
    venueId: '665f1c2e8a1b2c3d4e5f6a80',
    startsAt: GAME_START,
    umpireIds: [],
    scorerId: SCORER_ID,
    status: 'scheduled',
    revision: 2,
    changeHistory: [],
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

function buildEntry(id: string, teamEntryId: string, overrides: Partial<RosterEntryRecord> = {}): RosterEntryRecord {
  return {
    id,
    leagueId: LEAGUE_ID,
    seasonId: '665f1c2e8a1b2c3d4e5f6a78',
    tournamentId: TOURNAMENT_ID,
    teamEntryId,
    teamId: `${teamEntryId.slice(0, 22)}ff`,
    playerId: `${id.slice(0, 20)}ee${id.slice(-2)}`,
    number: Number.parseInt(id.slice(-2), 16) % 100,
    positions: [],
    status: 'approved',
    active: true,
    linkedByCurp: false,
    proposedAt: AT,
    proposedBy: OTHER_USER,
    revision: 1,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

const HOME_ENTRY = buildEntry('665f1c2e8a1b2c3d4e5f6b01', HOME_ID);
const AWAY_ENTRY = buildEntry('665f1c2e8a1b2c3d4e5f6b02', AWAY_ID);
const HIDDEN_ENTRY = buildEntry('665f1c2e8a1b2c3d4e5f6b03', AWAY_ID, { status: 'proposed', linkedByCurp: true });
const RELEASED_EARLY = buildEntry('665f1c2e8a1b2c3d4e5f6b04', HOME_ID, { status: 'released', to: '2027-03-06' });
const SECOND_HOME = buildEntry('665f1c2e8a1b2c3d4e5f6b05', HOME_ID);

function playerOf(entry: RosterEntryRecord): PlayerRecord {
  return {
    id: entry.playerId,
    leagueId: LEAGUE_ID,
    firstName: 'Fake',
    lastName: `Player ${entry.id.slice(-2)}`,
    revision: 1,
    createdAt: AT,
    updatedAt: AT,
  };
}

const INPUT: SaveGameReportDraftInput = {
  revision: 0,
  result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular' },
  participants: [
    { teamEntryId: HOME_ID, rosterEntryId: HOME_ENTRY.id, sheetNumber: '23/7' },
    { teamEntryId: AWAY_ID, rosterEntryId: AWAY_ENTRY.id },
  ],
};

function buildDraft(overrides: Partial<GameReportRecord> = {}): GameReportRecord {
  return {
    id: '665f1c2e8a1b2c3d4e5f6c01',
    leagueId: LEAGUE_ID,
    tournamentId: TOURNAMENT_ID,
    gameId: GAME_ID,
    source: 'manual',
    level: 'quick',
    status: 'draft',
    result: INPUT.result,
    participants: [
      { teamEntryId: HOME_ID, rosterEntryId: HOME_ENTRY.id, playerId: HOME_ENTRY.playerId, number: 1 },
      { teamEntryId: AWAY_ID, rosterEntryId: HIDDEN_ENTRY.id, playerId: HIDDEN_ENTRY.playerId, number: 3 },
    ],
    revision: 1,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

/** The draft the submission tests store: the first player of each side, both eligible. */
const DRAFT_OF_SUBMIT: Partial<GameReportRecord> = {
  participants: [
    { teamEntryId: HOME_ID, rosterEntryId: HOME_ENTRY.id, playerId: HOME_ENTRY.playerId, number: 1 },
    { teamEntryId: AWAY_ID, rosterEntryId: AWAY_ENTRY.id, playerId: AWAY_ENTRY.playerId, number: 2 },
  ],
};

/** A version the scorer submitted (version 1, revision 2), with both players eligible. */
const SUBMITTED_VERSION: Partial<GameReportRecord> = {
  ...DRAFT_OF_SUBMIT,
  status: 'submitted',
  version: 1,
  submittedBy: SCORER_ID,
  submittedAt: AT,
  revision: 2,
};

/** The version the board approved (version 1, revision 3). */
const APPROVED_VERSION: Partial<GameReportRecord> = {
  ...SUBMITTED_VERSION,
  status: 'approved',
  approvedBy: OTHER_USER,
  approvedAt: AT,
  revision: 3,
};

/** The id of the version a correction stores. */
const CORRECTION_ID = '665f1c2e8a1b2c3d4e5f6c02';

const HOME_TEAM_ID = '665f1c2e8a1b2c3d4e5f6d01';
const AWAY_TEAM_ID = '665f1c2e8a1b2c3d4e5f6d02';

function buildGameView(overrides: Partial<GameRecord> = {}): GameView {
  const team = (id: string) => ({ id, name: 'Fake Team', slug: 'fake-team', colors: { primary: '#112233' } });
  return {
    ...buildGame(overrides),
    home: { entryId: HOME_ID, team: team(HOME_TEAM_ID) },
    away: { entryId: AWAY_ID, team: team(AWAY_TEAM_ID) },
    venue: { id: '665f1c2e8a1b2c3d4e5f6a80', name: 'Fake Venue' },
    umpires: [],
  };
}

/** The code of the `AppError` a call rejects with, and its status. */
async function errorOf(call: Promise<unknown>): Promise<{ code: string; status: number; details?: unknown }> {
  try {
    await call;
  } catch (error) {
    if (error instanceof AppError) return { code: error.code, status: error.status, details: error.details };
    throw error;
  }
  throw new Error('expected the call to fail');
}

describe('GameReportsService', () => {
  let service: GameReportsService;
  let clock: FakeClock;
  let repository: {
    findDraft: jest.Mock<GameReportsRepository['findDraft']>;
    findLatestVersion: jest.Mock<GameReportsRepository['findLatestVersion']>;
    createDraft: jest.Mock<GameReportsRepository['createDraft']>;
    updateDraft: jest.Mock<GameReportsRepository['updateDraft']>;
    submitDraft: jest.Mock<GameReportsRepository['submitDraft']>;
    returnVersion: jest.Mock<GameReportsRepository['returnVersion']>;
    approveVersion: jest.Mock<GameReportsRepository['approveVersion']>;
    findApprovedVersion: jest.Mock<GameReportsRepository['findApprovedVersion']>;
    supersedeVersion: jest.Mock<GameReportsRepository['supersedeVersion']>;
    createCorrection: jest.Mock<GameReportsRepository['createCorrection']>;
  };
  let appearances: {
    recordForGame: jest.Mock<AppearancesService['recordForGame']>;
    replaceForGame: jest.Mock<AppearancesService['replaceForGame']>;
  };
  let tournaments: {
    lockOpenTournament: jest.Mock<TournamentsService['lockOpenTournament']>;
    lockUncancelledTournament: jest.Mock<TournamentsService['lockUncancelledTournament']>;
    findById: jest.Mock<TournamentsService['findById']>;
  };
  let games: {
    findRecord: jest.Mock<GamesService['findRecord']>;
    markResultSubmitted: jest.Mock<GamesService['markResultSubmitted']>;
    markResultReturned: jest.Mock<GamesService['markResultReturned']>;
    markResultPublished: jest.Mock<GamesService['markResultPublished']>;
    markResultCorrected: jest.Mock<GamesService['markResultCorrected']>;
    findById: jest.Mock<GamesService['findById']>;
  };
  let auditLog: { record: jest.Mock<AuditLogService['record']> };
  let rosters: { findInTeamEntries: jest.Mock<RostersService['findInTeamEntries']> };
  let organizations: { hasActiveMembership: jest.Mock<OrganizationsService['hasActiveMembership']> };

  beforeEach(async () => {
    clock = new FakeClock(new Date('2027-03-07T15:00:00.000Z'));
    repository = {
      findDraft: jest.fn(() => Promise.resolve<GameReportRecord | null>(null)),
      findLatestVersion: jest.fn(() => Promise.resolve<GameReportRecord | null>(null)),
      createDraft: jest.fn((owner, data) =>
        Promise.resolve(buildDraft({ ...owner, result: data.result, participants: data.participants })),
      ),
      updateDraft: jest.fn((_leagueId, _gameId, revision: number, data) =>
        Promise.resolve<GameReportRecord | null>(
          buildDraft({ result: data.result, participants: data.participants, revision: revision + 1 }),
        ),
      ),
      submitDraft: jest.fn((_leagueId, _gameId, revision: number, submission) =>
        Promise.resolve<GameReportRecord | null>(
          buildDraft({
            ...DRAFT_OF_SUBMIT,
            status: 'submitted',
            version: submission.version,
            submittedBy: submission.submittedBy,
            submittedAt: submission.submittedAt,
            revision: revision + 1,
          }),
        ),
      ),
      returnVersion: jest.fn((_leagueId, _gameId, version: number, revision: number, comment: string) =>
        Promise.resolve<GameReportRecord | null>(
          buildDraft({
            ...SUBMITTED_VERSION,
            version,
            status: 'returned',
            reviewComment: comment,
            revision: revision + 1,
          }),
        ),
      ),
      approveVersion: jest.fn((_leagueId, _gameId, version: number, revision: number, approval) =>
        Promise.resolve<GameReportRecord | null>(
          buildDraft({ ...SUBMITTED_VERSION, version, status: 'approved', ...approval, revision: revision + 1 }),
        ),
      ),
      findApprovedVersion: jest.fn(() => Promise.resolve<GameReportRecord | null>(null)),
      supersedeVersion: jest.fn((_leagueId, _gameId, version: number, revision: number) =>
        Promise.resolve<GameReportRecord | null>(
          buildDraft({ ...APPROVED_VERSION, version, status: 'superseded', revision: revision + 1 }),
        ),
      ),
      createCorrection: jest.fn((owner, correction) =>
        Promise.resolve(
          buildDraft({
            ...owner,
            id: CORRECTION_ID,
            version: correction.version,
            status: 'approved',
            result: correction.result,
            participants: correction.participants,
            correctionReason: correction.correctionReason,
            submittedBy: correction.correctedBy,
            submittedAt: correction.correctedAt,
            approvedBy: correction.correctedBy,
            approvedAt: correction.correctedAt,
            revision: 1,
          }),
        ),
      ),
    };
    appearances = { recordForGame: jest.fn(() => Promise.resolve()), replaceForGame: jest.fn(() => Promise.resolve()) };
    tournaments = {
      lockOpenTournament: jest.fn(() => Promise.resolve(buildTournament())),
      lockUncancelledTournament: jest.fn(() => Promise.resolve(buildTournament())),
      findById: jest.fn(() => Promise.resolve(buildTournament())),
    };
    games = {
      findRecord: jest.fn(() => Promise.resolve(buildGame())),
      markResultSubmitted: jest.fn((game: GameRecord) =>
        Promise.resolve(buildGame({ ...game, status: 'submitted', revision: game.revision + 1 })),
      ),
      markResultReturned: jest.fn((game: GameRecord) =>
        Promise.resolve(buildGame({ ...game, status: 'returned', revision: game.revision + 1 })),
      ),
      markResultPublished: jest.fn((game: GameRecord, result) =>
        Promise.resolve(buildGame({ ...game, status: 'published', result, revision: game.revision + 1 })),
      ),
      markResultCorrected: jest.fn((game: GameRecord, result) =>
        Promise.resolve(buildGame({ ...game, result, revision: game.revision + 1 })),
      ),
      findById: jest.fn(() => Promise.resolve(buildGameView({ status: 'published' }))),
    };
    auditLog = {
      record: jest.fn((entry: AuditLogEntry) => Promise.resolve<AuditLogRecord>({ ...entry, id: 'audit-1', at: AT })),
    };
    rosters = {
      findInTeamEntries: jest.fn(() => Promise.resolve([HOME_ENTRY, AWAY_ENTRY, HIDDEN_ENTRY, RELEASED_EARLY])),
    };
    organizations = { hasActiveMembership: jest.fn(() => Promise.resolve(true)) };
    const players = {
      findByIds: jest.fn((_leagueId: string, ids: readonly string[]) =>
        Promise.resolve(
          [HOME_ENTRY, AWAY_ENTRY, HIDDEN_ENTRY, RELEASED_EARLY, SECOND_HOME]
            .filter(({ playerId }) => ids.includes(playerId))
            .map(playerOf),
        ),
      ),
    };
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        GameReportsService,
        { provide: GameReportsRepository, useValue: repository },
        { provide: LeagueContextService, useValue: { assertLeagueExists: jest.fn(() => Promise.resolve()) } },
        { provide: TournamentsService, useValue: tournaments },
        { provide: GamesService, useValue: games },
        { provide: RostersService, useValue: rosters },
        { provide: PlayersService, useValue: players },
        { provide: OrganizationsService, useValue: organizations },
        { provide: AppearancesService, useValue: appearances },
        { provide: TransactionRunner, useValue: transactions },
        { provide: AuditLogService, useValue: auditLog },
        { provide: Clock, useValue: clock },
      ],
    }).compile();
    service = moduleRef.get(GameReportsService);
  });

  describe('saveDraft', () => {
    it('creates the draft with the player and number of each roster entry, never the client’s', async () => {
      const saved = await service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, INPUT, SCORER);

      expect(repository.createDraft).toHaveBeenCalledWith(
        { leagueId: LEAGUE_ID, tournamentId: TOURNAMENT_ID, gameId: GAME_ID },
        {
          result: INPUT.result,
          participants: [
            {
              teamEntryId: HOME_ID,
              rosterEntryId: HOME_ENTRY.id,
              playerId: HOME_ENTRY.playerId,
              number: HOME_ENTRY.number,
              sheetNumber: '23/7',
            },
            {
              teamEntryId: AWAY_ID,
              rosterEntryId: AWAY_ENTRY.id,
              playerId: AWAY_ENTRY.playerId,
              number: AWAY_ENTRY.number,
            },
          ],
        },
        FAKE_SESSION,
      );
      expect(saved.participants[0]?.player).toEqual({
        id: HOME_ENTRY.playerId,
        firstName: 'Fake',
        lastName: 'Player 01',
      });
    });

    it('locks the open tournament and checks the scorer’s membership in the transaction', async () => {
      await service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, INPUT, SCORER);

      expect(tournaments.lockOpenTournament).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);
      expect(organizations.hasActiveMembership).toHaveBeenCalledWith(
        LEAGUE_ID,
        SCORER_ID,
        LEAGUE_ROLES.SCORER,
        FAKE_SESSION,
      );
    });

    it('replaces the stored draft from its revision', async () => {
      repository.findDraft.mockResolvedValue(buildDraft({ revision: 3 }));

      const saved = await service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { ...INPUT, revision: 3 }, SCORER);

      expect(repository.updateDraft).toHaveBeenCalledWith(LEAGUE_ID, GAME_ID, 3, expect.anything(), FAKE_SESSION);
      expect(saved.revision).toBe(4);
    });

    it('lets a returned game be captured', async () => {
      games.findRecord.mockResolvedValue(buildGame({ status: 'returned' }));

      await expect(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, INPUT, SCORER)).resolves.toBeDefined();
    });

    it.each([
      ['another account', buildGame({ scorerId: OTHER_USER })],
      ['a game without a scorer', buildGame({ scorerId: undefined })],
    ])('answers 403 FORBIDDEN for %s', async (_case, game) => {
      games.findRecord.mockResolvedValue(game);

      expect(await errorOf(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, INPUT, SCORER))).toEqual({
        code: 'FORBIDDEN',
        status: HttpStatus.FORBIDDEN,
        details: undefined,
      });
    });

    it('answers 403 FORBIDDEN to the assigned scorer whose role was removed', async () => {
      organizations.hasActiveMembership.mockResolvedValue(false);

      const error = await errorOf(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, INPUT, SCORER));

      expect(error.code).toBe('FORBIDDEN');
    });

    it.each([
      ['a first save while a draft exists', buildDraft({ revision: 1 }), 0],
      ['a stale revision', buildDraft({ revision: 2 }), 1],
      ['a revision without a draft', null, 1],
    ])('answers 409 GAME_REPORT_REVISION_CONFLICT to %s', async (_case, draft, revision) => {
      repository.findDraft.mockResolvedValue(draft);

      const error = await errorOf(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { ...INPUT, revision }, SCORER));

      expect(error).toMatchObject({ code: 'GAME_REPORT_REVISION_CONFLICT', status: HttpStatus.CONFLICT });
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT when the draft changed before the update', async () => {
      repository.findDraft.mockResolvedValue(buildDraft());
      repository.updateDraft.mockResolvedValue(null);

      const error = await errorOf(
        service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { ...INPUT, revision: 1 }, SCORER),
      );

      expect(error.code).toBe('GAME_REPORT_REVISION_CONFLICT');
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT when another first save stored the draft', async () => {
      repository.createDraft.mockRejectedValue(new DuplicateKeyError(['leagueId', 'gameId']));

      const error = await errorOf(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, INPUT, SCORER));

      expect(error.code).toBe('GAME_REPORT_REVISION_CONFLICT');
    });

    it.each(['postponed', 'cancelled', 'submitted', 'published'] as const)(
      'answers 409 GAME_NOT_CAPTURABLE for a %s game',
      async (status) => {
        games.findRecord.mockResolvedValue(buildGame({ status }));

        const error = await errorOf(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, INPUT, SCORER));

        expect(error).toMatchObject({ code: 'GAME_NOT_CAPTURABLE', status: HttpStatus.CONFLICT });
      },
    );

    it('answers 409 GAME_NOT_STARTED the day before the game, in the league’s calendar', async () => {
      // 23:59 on March 6 in Mérida is already March 7 in UTC.
      clock.set(new Date('2027-03-07T05:59:00.000Z'));

      const error = await errorOf(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, INPUT, SCORER));

      expect(error).toMatchObject({ code: 'GAME_NOT_STARTED', status: HttpStatus.CONFLICT });
    });

    it('accepts a save on the game day before its start time', async () => {
      clock.set(new Date('2027-03-07T06:00:00.000Z'));

      await expect(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, INPUT, SCORER)).resolves.toBeDefined();
    });

    it('answers 400 VALIDATION_FAILED on result.tiebreak to a tiebreak when the runs differ', async () => {
      const input = {
        ...INPUT,
        result: { ...INPUT.result, tiebreak: { method: 'coinToss', winnerEntryId: HOME_ID } },
      } as const;

      const error = await errorOf(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, input, SCORER));

      expect(error).toEqual({
        code: 'VALIDATION_FAILED',
        status: HttpStatus.BAD_REQUEST,
        details: { fields: [{ field: 'result.tiebreak', constraints: ['tiebreakWithoutTie'] }] },
      });
    });

    it('answers 400 GAME_RESULT_TIED to a tie without a tiebreak', async () => {
      const input = { ...INPUT, result: { ...INPUT.result, awayRuns: 5 } };

      const error = await errorOf(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, input, SCORER));

      expect(error).toMatchObject({ code: 'GAME_RESULT_TIED', status: HttpStatus.BAD_REQUEST });
    });

    it('answers 409 GAME_TIEBREAK_NOT_ALLOWED to a coin toss in an extra innings tournament', async () => {
      tournaments.lockOpenTournament.mockResolvedValue(
        buildTournament({ settings: { ...DEFAULT_TOURNAMENT_SETTINGS, gameTiebreak: { method: 'extraInnings' } } }),
      );
      const input = {
        ...INPUT,
        result: { ...INPUT.result, awayRuns: 5, tiebreak: { method: 'coinToss', winnerEntryId: AWAY_ID } },
      } as const;

      const error = await errorOf(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, input, SCORER));

      expect(error).toMatchObject({ code: 'GAME_TIEBREAK_NOT_ALLOWED', status: HttpStatus.CONFLICT });
    });

    it('answers 400 GAME_PARTICIPANTS_INVALID to a side without participants', async () => {
      const input = { ...INPUT, participants: INPUT.participants.slice(0, 1) };

      const error = await errorOf(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, input, SCORER));

      expect(error).toMatchObject({ code: 'GAME_PARTICIPANTS_INVALID', status: HttpStatus.BAD_REQUEST });
    });

    it.each([
      ['an entry of the other side', { teamEntryId: AWAY_ID, rosterEntryId: SECOND_HOME.id }, SECOND_HOME.id],
      [
        'an entry released before the game day',
        { teamEntryId: HOME_ID, rosterEntryId: RELEASED_EARLY.id },
        RELEASED_EARLY.id,
      ],
    ])('answers 409 GAME_PARTICIPANT_INVALID with the entry for %s', async (_case, extra, rosterEntryId) => {
      rosters.findInTeamEntries.mockResolvedValue([HOME_ENTRY, AWAY_ENTRY, RELEASED_EARLY, SECOND_HOME]);
      const input = { ...INPUT, participants: [...INPUT.participants, extra] };

      const error = await errorOf(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, input, SCORER));

      expect(error).toEqual({
        code: 'GAME_PARTICIPANT_INVALID',
        status: HttpStatus.CONFLICT,
        details: { rosterEntryId },
      });
      expect(repository.createDraft).not.toHaveBeenCalled();
    });
  });

  describe('a player transferred between the two teams of the game', () => {
    // The away entry is the same player as the home one: released from home on the game day, proposed away.
    const TRANSFERRED = { ...AWAY_ENTRY, playerId: HOME_ENTRY.playerId };

    it('refuses the save with 400 GAME_PARTICIPANTS_INVALID naming both entries', async () => {
      rosters.findInTeamEntries.mockResolvedValue([
        { ...HOME_ENTRY, status: 'released', to: '2027-03-07' },
        TRANSFERRED,
      ]);

      const error = await errorOf(service.saveDraft(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, INPUT, SCORER));

      expect(error).toEqual({
        code: 'GAME_PARTICIPANTS_INVALID',
        status: HttpStatus.BAD_REQUEST,
        details: { rosterEntryIds: [HOME_ENTRY.id, AWAY_ENTRY.id] },
      });
      expect(repository.createDraft).not.toHaveBeenCalled();
    });
  });

  describe('findReport', () => {
    it('gives the board the draft with every player named', async () => {
      repository.findDraft.mockResolvedValue(buildDraft());

      const report = await service.findReport(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, BOARD);

      expect(report.participants.map(({ player }) => player?.lastName)).toEqual(['Player 01', 'Player 03']);
      expect(organizations.hasActiveMembership).not.toHaveBeenCalled();
    });

    it('hides from the scorer a player linked by CURP and not approved', async () => {
      repository.findDraft.mockResolvedValue(buildDraft());

      const report = await service.findReport(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, SCORER);

      expect(report.participants.map(({ player }) => player)).toEqual([
        { id: HOME_ENTRY.playerId, firstName: 'Fake', lastName: 'Player 01' },
        null,
      ]);
      expect(report.participants[1]).toMatchObject({ rosterEntryId: HIDDEN_ENTRY.id, number: 3 });
    });

    it('falls back to the latest version when there is no draft', async () => {
      repository.findLatestVersion.mockResolvedValue(buildDraft({ status: 'submitted', version: 2 }));

      const report = await service.findReport(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, BOARD);

      expect(report).toMatchObject({ status: 'submitted', version: 2 });
    });

    it('answers 404 GAME_REPORT_NOT_FOUND when the game has no report', async () => {
      const error = await errorOf(service.findReport(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, BOARD));

      expect(error).toMatchObject({ code: 'GAME_REPORT_NOT_FOUND', status: HttpStatus.NOT_FOUND });
    });

    it('answers 403 FORBIDDEN to a member who is neither the board nor the assigned scorer', async () => {
      repository.findDraft.mockResolvedValue(buildDraft());

      const error = await errorOf(
        service.findReport(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { userId: OTHER_USER, isBoard: false }),
      );

      expect(error.code).toBe('FORBIDDEN');
      expect(repository.findDraft).not.toHaveBeenCalled();
    });

    it('fails as a broken invariant when a participant’s roster entry is missing', async () => {
      repository.findDraft.mockResolvedValue(buildDraft());
      rosters.findInTeamEntries.mockResolvedValue([HOME_ENTRY]);

      await expect(service.findReport(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, BOARD)).rejects.toThrow(
        'A report participant points to a missing roster entry',
      );
    });
  });

  describe('findRoster', () => {
    it('offers each side the entries that may play that day, the hidden player without a name', async () => {
      const roster = await service.findRoster(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, SCORER);

      expect(roster.home).toEqual({
        entryId: HOME_ID,
        players: [
          {
            rosterEntryId: HOME_ENTRY.id,
            number: HOME_ENTRY.number,
            status: 'approved',
            player: { id: HOME_ENTRY.playerId, firstName: 'Fake', lastName: 'Player 01' },
          },
        ],
      });
      expect(roster.away.players.map(({ rosterEntryId, player }) => [rosterEntryId, player === null])).toEqual([
        [AWAY_ENTRY.id, false],
        [HIDDEN_ENTRY.id, true],
      ]);
    });

    it('names the hidden player to the board', async () => {
      const roster = await service.findRoster(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, BOARD);

      expect(roster.away.players.every(({ player }) => player !== null)).toBe(true);
    });
  });

  describe('submit', () => {
    const SUBMISSION = { gameRevision: 2, reportRevision: 1 };
    const DRAFT = buildDraft(DRAFT_OF_SUBMIT);

    function submit(input = SUBMISSION, caller = SCORER) {
      return service.submit(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, input, caller, CONTEXT);
    }

    beforeEach(() => {
      repository.findDraft.mockResolvedValue(DRAFT);
    });

    it('turns the draft into version 1 with who, when and the winner, and marks the game submitted', async () => {
      const submitted = await submit();

      expect(repository.submitDraft).toHaveBeenCalledWith(
        LEAGUE_ID,
        GAME_ID,
        1,
        { version: 1, submittedBy: SCORER_ID, submittedAt: clock.now(), winnerEntryId: HOME_ID },
        FAKE_SESSION,
      );
      expect(games.markResultSubmitted).toHaveBeenCalledWith(buildGame(), SCORER_ID, FAKE_SESSION);
      expect(submitted.report).toMatchObject({ status: 'submitted', version: 1 });
      expect(submitted.game).toEqual({ status: 'submitted', revision: 3 });
    });

    it('numbers the version after the highest one of the game', async () => {
      games.findRecord.mockResolvedValue(buildGame({ status: 'returned' }));
      repository.findLatestVersion.mockResolvedValue(buildDraft({ status: 'returned', version: 2 }));

      await submit();

      expect(repository.submitDraft).toHaveBeenCalledWith(
        LEAGUE_ID,
        GAME_ID,
        1,
        expect.objectContaining({ version: 3 }),
        FAKE_SESSION,
      );
    });

    it('takes the coin-toss winner of a tie as the winner', async () => {
      repository.findDraft.mockResolvedValue(
        buildDraft({
          ...DRAFT,
          result: {
            homeRuns: 4,
            awayRuns: 4,
            inningsPlayed: 9,
            type: 'regular',
            tiebreak: { method: 'coinToss', winnerEntryId: AWAY_ID },
          },
        }),
      );

      await submit();

      expect(repository.submitDraft).toHaveBeenCalledWith(
        LEAGUE_ID,
        GAME_ID,
        1,
        expect.objectContaining({ winnerEntryId: AWAY_ID }),
        FAKE_SESSION,
      );
    });

    it('records gameReport.submitted with the field names only, in the transaction', async () => {
      await submit();

      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_REPORT_SUBMITTED,
          actorType: 'user',
          actorId: SCORER_ID,
          requestId: 'req-1',
          organizationId: LEAGUE_ID,
          entityType: 'gameReport',
          entityId: DRAFT.id,
          changedFields: ['status', 'version', 'submittedBy', 'submittedAt'],
        },
        FAKE_SESSION,
      );
    });

    it.each([
      ['another account', buildGame({ scorerId: OTHER_USER }), 'FORBIDDEN', HttpStatus.FORBIDDEN],
      ['a stale game revision', buildGame({ revision: 5 }), 'GAME_REVISION_CONFLICT', HttpStatus.CONFLICT],
      ['a submitted game', buildGame({ status: 'submitted' }), 'GAME_NOT_CAPTURABLE', HttpStatus.CONFLICT],
      ['a postponed game', buildGame({ status: 'postponed' }), 'GAME_NOT_CAPTURABLE', HttpStatus.CONFLICT],
      [
        'a game whose day has not come',
        buildGame({ startsAt: new Date('2027-03-14T16:00:00.000Z') }),
        'GAME_NOT_STARTED',
        HttpStatus.CONFLICT,
      ],
    ])('refuses %s, writing nothing', async (_case, game, code, status) => {
      games.findRecord.mockResolvedValue(game);

      const error = await errorOf(submit());

      expect(error).toMatchObject({ code, status });
      expect(repository.submitDraft).not.toHaveBeenCalled();
      expect(games.markResultSubmitted).not.toHaveBeenCalled();
    });

    it('checks the game revision before its status, so a stale screen reloads', async () => {
      games.findRecord.mockResolvedValue(buildGame({ status: 'submitted', revision: 3 }));

      expect((await errorOf(submit())).code).toBe('GAME_REVISION_CONFLICT');
    });

    it('answers 404 GAME_REPORT_NOT_FOUND without a draft', async () => {
      repository.findDraft.mockResolvedValue(null);

      expect(await errorOf(submit())).toMatchObject({ code: 'GAME_REPORT_NOT_FOUND', status: HttpStatus.NOT_FOUND });
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT to a stale draft revision', async () => {
      const error = await errorOf(submit({ gameRevision: 2, reportRevision: 2 }));

      expect(error).toMatchObject({ code: 'GAME_REPORT_REVISION_CONFLICT', status: HttpStatus.CONFLICT });
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT when the draft changes before the write', async () => {
      repository.submitDraft.mockResolvedValue(null);

      expect((await errorOf(submit())).code).toBe('GAME_REPORT_REVISION_CONFLICT');
      expect(games.markResultSubmitted).not.toHaveBeenCalled();
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT when the version number is taken', async () => {
      repository.submitDraft.mockRejectedValue(new DuplicateKeyError(['leagueId', 'gameId', 'version']));

      expect((await errorOf(submit())).code).toBe('GAME_REPORT_REVISION_CONFLICT');
    });

    it('checks the roster again: a player released before the game date → 409 GAME_PARTICIPANT_INVALID', async () => {
      rosters.findInTeamEntries.mockResolvedValue([
        { ...HOME_ENTRY, status: 'released', to: '2027-03-01' },
        AWAY_ENTRY,
      ]);

      expect(await errorOf(submit())).toEqual({
        code: 'GAME_PARTICIPANT_INVALID',
        status: HttpStatus.CONFLICT,
        details: { rosterEntryId: HOME_ENTRY.id },
      });
      expect(repository.submitDraft).not.toHaveBeenCalled();
    });

    it('checks the tiebreak setting again: a coin toss in an extra-innings tournament → 409', async () => {
      tournaments.lockOpenTournament.mockResolvedValue(
        buildTournament({
          settings: {
            ...DEFAULT_TOURNAMENT_SETTINGS,
            gameTiebreak: { ...DEFAULT_TOURNAMENT_SETTINGS.gameTiebreak, method: 'extraInnings' },
          },
        }),
      );
      repository.findDraft.mockResolvedValue(
        buildDraft({
          ...DRAFT,
          result: {
            homeRuns: 4,
            awayRuns: 4,
            inningsPlayed: 9,
            type: 'regular',
            tiebreak: { method: 'coinToss', winnerEntryId: AWAY_ID },
          },
        }),
      );

      expect((await errorOf(submit())).code).toBe('GAME_TIEBREAK_NOT_ALLOWED');
    });

    it('lets the failure of the game update reject the whole submission', async () => {
      games.markResultSubmitted.mockRejectedValue(
        new AppError(BASEBALL_ERRORS.GAME_REVISION_CONFLICT, HttpStatus.CONFLICT),
      );

      expect((await errorOf(submit())).code).toBe('GAME_REVISION_CONFLICT');
      expect(auditLog.record).not.toHaveBeenCalled();
    });
  });
  describe('returnReport', () => {
    const RETURN = { gameRevision: 2, reportRevision: 2, comment: 'Fake comment: check the away players' };
    const BOARD_CONTEXT: AuditContext = { actor: { type: 'user', id: OTHER_USER }, requestId: 'req-2' };

    function returnReport(input: Parameters<GameReportsService['returnReport']>[3] = RETURN) {
      return service.returnReport(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, input, BOARD, BOARD_CONTEXT);
    }

    beforeEach(() => {
      games.findRecord.mockResolvedValue(buildGame({ status: 'submitted' }));
      repository.findLatestVersion.mockResolvedValue(buildDraft(SUBMITTED_VERSION));
    });

    it('returns the version with the comment and moves the game to returned', async () => {
      const returned = await returnReport();

      expect(repository.returnVersion).toHaveBeenCalledWith(LEAGUE_ID, GAME_ID, 1, 2, RETURN.comment, FAKE_SESSION);
      expect(games.markResultReturned).toHaveBeenCalledWith(
        buildGame({ status: 'submitted' }),
        OTHER_USER,
        FAKE_SESSION,
      );
      expect(returned.report).toMatchObject({ status: 'returned', reviewComment: RETURN.comment, revision: 3 });
      expect(returned.game).toEqual({ status: 'returned', revision: 3 });
    });

    it('records gameReport.returned with the field names, never the comment', async () => {
      await returnReport();

      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_REPORT_RETURNED,
          actorType: 'user',
          actorId: OTHER_USER,
          requestId: 'req-2',
          organizationId: LEAGUE_ID,
          entityType: 'gameReport',
          entityId: '665f1c2e8a1b2c3d4e5f6c01',
          changedFields: ['status', 'reviewComment'],
        },
        FAKE_SESSION,
      );
      expect(JSON.stringify(auditLog.record.mock.calls)).not.toContain('Fake comment');
    });

    it('answers 400 GAME_REASON_REQUIRED without a comment, writing nothing', async () => {
      const error = await errorOf(returnReport({ gameRevision: 2, reportRevision: 2 }));

      expect(error).toMatchObject({ code: 'GAME_REASON_REQUIRED', status: HttpStatus.BAD_REQUEST });
      expect(repository.returnVersion).not.toHaveBeenCalled();
    });

    it.each([
      ['a stale game revision', buildGame({ status: 'submitted', revision: 7 }), 'GAME_REVISION_CONFLICT'],
      ['a scheduled game', buildGame({ status: 'scheduled' }), 'GAME_STATUS_TRANSITION_INVALID'],
      ['a returned game', buildGame({ status: 'returned' }), 'GAME_STATUS_TRANSITION_INVALID'],
      ['a published game', buildGame({ status: 'published' }), 'GAME_STATUS_TRANSITION_INVALID'],
    ])('answers 409 to %s, writing nothing', async (_case, game, code) => {
      games.findRecord.mockResolvedValue(game);

      const error = await errorOf(returnReport());

      expect(error).toMatchObject({ code, status: HttpStatus.CONFLICT });
      expect(repository.returnVersion).not.toHaveBeenCalled();
      expect(games.markResultReturned).not.toHaveBeenCalled();
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT to a stale version revision', async () => {
      const error = await errorOf(returnReport({ ...RETURN, reportRevision: 1 }));

      expect(error).toMatchObject({ code: 'GAME_REPORT_REVISION_CONFLICT', status: HttpStatus.CONFLICT });
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT when the version changes before the write', async () => {
      repository.returnVersion.mockResolvedValue(null);

      expect((await errorOf(returnReport())).code).toBe('GAME_REPORT_REVISION_CONFLICT');
      expect(games.markResultReturned).not.toHaveBeenCalled();
    });

    it('answers 404 GAME_REPORT_NOT_FOUND when the latest version is not submitted', async () => {
      repository.findLatestVersion.mockResolvedValue(buildDraft({ ...SUBMITTED_VERSION, status: 'returned' }));

      expect(await errorOf(returnReport())).toMatchObject({ code: 'GAME_REPORT_NOT_FOUND', status: 404 });
    });

    it('locks the open tournament first', async () => {
      tournaments.lockOpenTournament.mockRejectedValue(
        new AppError(BASEBALL_ERRORS.TOURNAMENT_CLOSED, HttpStatus.CONFLICT),
      );

      expect((await errorOf(returnReport())).code).toBe('TOURNAMENT_CLOSED');
      expect(games.findRecord).not.toHaveBeenCalled();
    });
  });

  describe('approve', () => {
    const APPROVAL = { gameRevision: 2, reportRevision: 2 };
    const BOARD_CONTEXT: AuditContext = { actor: { type: 'user', id: OTHER_USER }, requestId: 'req-3' };

    function approve(caller: GameReportCaller = BOARD, input = APPROVAL) {
      return service.approve(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, input, caller, BOARD_CONTEXT);
    }

    beforeEach(() => {
      games.findRecord.mockResolvedValue(buildGame({ status: 'submitted' }));
      repository.findLatestVersion.mockResolvedValue(buildDraft(SUBMITTED_VERSION));
    });

    it('approves the version with who and when, and publishes the game with its result', async () => {
      const approved = await approve();

      expect(repository.approveVersion).toHaveBeenCalledWith(
        LEAGUE_ID,
        GAME_ID,
        1,
        2,
        { approvedBy: OTHER_USER, approvedAt: clock.now() },
        FAKE_SESSION,
      );
      expect(games.markResultPublished).toHaveBeenCalledWith(
        buildGame({ status: 'submitted' }),
        {
          homeRuns: 5,
          awayRuns: 3,
          inningsPlayed: 7,
          type: 'regular',
          winnerEntryId: HOME_ID,
          reportId: '665f1c2e8a1b2c3d4e5f6c01',
          version: 1,
          publishedAt: clock.now(),
        },
        OTHER_USER,
        FAKE_SESSION,
      );
      expect(approved.report).toMatchObject({ status: 'approved', revision: 3 });
      expect(approved.game).toEqual({ status: 'published', revision: 3 });
    });

    it('inserts one scoresheet appearance per participant, with the league date of the game', async () => {
      await approve();

      expect(appearances.recordForGame).toHaveBeenCalledWith(
        [HOME_ENTRY, AWAY_ENTRY].map((entry) => ({
          leagueId: LEAGUE_ID,
          tournamentId: TOURNAMENT_ID,
          gameId: GAME_ID,
          reportId: '665f1c2e8a1b2c3d4e5f6c01',
          teamEntryId: entry.teamEntryId,
          rosterEntryId: entry.id,
          playerId: entry.playerId,
          number: entry === HOME_ENTRY ? 1 : 2,
          type: 'scoresheet',
          gameDate: '2027-03-07',
        })),
        FAKE_SESSION,
      );
    });

    it('takes the coin-toss winner of a tie as the winner, and publishes the tiebreak', async () => {
      const tie = {
        homeRuns: 4,
        awayRuns: 4,
        inningsPlayed: 9,
        type: 'regular' as const,
        tiebreak: { method: 'coinToss' as const, winnerEntryId: AWAY_ID },
      };
      repository.findLatestVersion.mockResolvedValue(buildDraft({ ...SUBMITTED_VERSION, result: tie }));
      repository.approveVersion.mockResolvedValue(
        buildDraft({ ...SUBMITTED_VERSION, status: 'approved', result: tie, revision: 3 }),
      );

      await approve();

      expect(games.markResultPublished).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ winnerEntryId: AWAY_ID, tiebreak: tie.tiebreak }),
        OTHER_USER,
        FAKE_SESSION,
      );
    });

    it('takes the away team as the winner when it scored more', async () => {
      const awayWin = { homeRuns: 1, awayRuns: 6, inningsPlayed: 7, type: 'regular' as const };
      repository.findLatestVersion.mockResolvedValue(buildDraft({ ...SUBMITTED_VERSION, result: awayWin }));
      repository.approveVersion.mockResolvedValue(
        buildDraft({ ...SUBMITTED_VERSION, status: 'approved', result: awayWin, revision: 3 }),
      );

      await approve();

      expect(games.markResultPublished).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ winnerEntryId: AWAY_ID }),
        OTHER_USER,
        FAKE_SESSION,
      );
    });

    it('records game.published with the field names and no reason when another account submitted', async () => {
      await approve();

      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_PUBLISHED,
          actorType: 'user',
          actorId: OTHER_USER,
          requestId: 'req-3',
          organizationId: LEAGUE_ID,
          entityType: 'game',
          entityId: GAME_ID,
          changedFields: ['status', 'result'],
        },
        FAKE_SESSION,
      );
    });

    it('records the reason selfApproved when the approver submitted the version', async () => {
      await approve({ userId: SCORER_ID, isBoard: true });

      expect(auditLog.record).toHaveBeenCalledWith(
        expect.objectContaining({ action: BASEBALL_AUDIT_ACTIONS.GAME_PUBLISHED, reason: 'selfApproved' }),
        FAKE_SESSION,
      );
    });

    it('refuses a player on both sides before writing an appearance → 400 GAME_PARTICIPANTS_INVALID', async () => {
      rosters.findInTeamEntries.mockResolvedValue([HOME_ENTRY, { ...AWAY_ENTRY, playerId: HOME_ENTRY.playerId }]);

      expect(await errorOf(approve())).toEqual({
        code: 'GAME_PARTICIPANTS_INVALID',
        status: HttpStatus.BAD_REQUEST,
        details: { rosterEntryIds: [HOME_ENTRY.id, AWAY_ENTRY.id] },
      });
      expect(repository.approveVersion).not.toHaveBeenCalled();
      expect(appearances.recordForGame).not.toHaveBeenCalled();
    });

    it('checks the roster again: a player released before the game date → 409 GAME_PARTICIPANT_INVALID', async () => {
      rosters.findInTeamEntries.mockResolvedValue([
        HOME_ENTRY,
        { ...AWAY_ENTRY, status: 'released', to: '2027-03-06' },
      ]);

      expect(await errorOf(approve())).toEqual({
        code: 'GAME_PARTICIPANT_INVALID',
        status: HttpStatus.CONFLICT,
        details: { rosterEntryId: AWAY_ENTRY.id },
      });
      expect(repository.approveVersion).not.toHaveBeenCalled();
      expect(appearances.recordForGame).not.toHaveBeenCalled();
    });

    it.each([
      ['a stale game revision', buildGame({ status: 'submitted', revision: 9 }), 'GAME_REVISION_CONFLICT'],
      ['a scheduled game', buildGame({ status: 'scheduled' }), 'GAME_STATUS_TRANSITION_INVALID'],
      ['a returned game', buildGame({ status: 'returned' }), 'GAME_STATUS_TRANSITION_INVALID'],
    ])('answers 409 to %s, writing nothing', async (_case, game, code) => {
      games.findRecord.mockResolvedValue(game);

      expect(await errorOf(approve())).toMatchObject({ code, status: HttpStatus.CONFLICT });
      expect(repository.approveVersion).not.toHaveBeenCalled();
      expect(games.markResultPublished).not.toHaveBeenCalled();
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT when the version changes before the write', async () => {
      repository.approveVersion.mockResolvedValue(null);

      expect((await errorOf(approve())).code).toBe('GAME_REPORT_REVISION_CONFLICT');
      expect(appearances.recordForGame).not.toHaveBeenCalled();
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT when a player already has an appearance in the game', async () => {
      appearances.recordForGame.mockRejectedValue(new DuplicateKeyError(['leagueId', 'gameId', 'playerId']));

      expect((await errorOf(approve())).code).toBe('GAME_REPORT_REVISION_CONFLICT');
      expect(games.markResultPublished).not.toHaveBeenCalled();
    });

    it('fails as a broken invariant on a submitted report without a version', async () => {
      repository.findLatestVersion.mockResolvedValue(buildDraft({ ...SUBMITTED_VERSION, version: undefined }));

      await expect(approve()).rejects.toThrow('A submitted report without a version');
    });
  });

  describe('correct', () => {
    const BOARD_CONTEXT: AuditContext = { actor: { type: 'user', id: OTHER_USER }, requestId: 'req-4' };
    const PUBLISHED_RESULT = {
      homeRuns: 5,
      awayRuns: 3,
      inningsPlayed: 7,
      type: 'regular' as const,
      winnerEntryId: HOME_ID,
      reportId: '665f1c2e8a1b2c3d4e5f6c01',
      version: 1,
      publishedAt: AT,
    };
    const REASON = 'Fake reason: one more run in the 5th';
    /** 6–3 with the second home player instead of the first. */
    const CORRECTION: CorrectGameReportInput = {
      gameRevision: 3,
      result: { homeRuns: 6, awayRuns: 3, inningsPlayed: 7, type: 'regular' },
      participants: [
        { teamEntryId: HOME_ID, rosterEntryId: SECOND_HOME.id },
        { teamEntryId: AWAY_ID, rosterEntryId: AWAY_ENTRY.id },
      ],
      reason: REASON,
    };

    function correct(input: CorrectGameReportInput = CORRECTION, caller: GameReportCaller = BOARD) {
      return service.correct(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, input, caller, BOARD_CONTEXT);
    }

    beforeEach(() => {
      games.findRecord.mockResolvedValue(buildGame({ status: 'published', revision: 3, result: PUBLISHED_RESULT }));
      repository.findLatestVersion.mockResolvedValue(buildDraft(APPROVED_VERSION));
      rosters.findInTeamEntries.mockResolvedValue([HOME_ENTRY, AWAY_ENTRY, SECOND_HOME]);
    });

    it('supersedes the approved version and stores the correction as the next approved one', async () => {
      const corrected = await correct();

      expect(tournaments.lockUncancelledTournament).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);
      expect(tournaments.lockOpenTournament).not.toHaveBeenCalled();
      expect(repository.supersedeVersion).toHaveBeenCalledWith(LEAGUE_ID, GAME_ID, 1, 3, FAKE_SESSION);
      expect(repository.createCorrection).toHaveBeenCalledWith(
        { leagueId: LEAGUE_ID, tournamentId: TOURNAMENT_ID, gameId: GAME_ID },
        {
          version: 2,
          result: { ...CORRECTION.result, winnerEntryId: HOME_ID },
          participants: [
            { teamEntryId: HOME_ID, rosterEntryId: SECOND_HOME.id, playerId: SECOND_HOME.playerId, number: 5 },
            { teamEntryId: AWAY_ID, rosterEntryId: AWAY_ENTRY.id, playerId: AWAY_ENTRY.playerId, number: 2 },
          ],
          correctionReason: REASON,
          correctedBy: OTHER_USER,
          correctedAt: clock.now(),
        },
        FAKE_SESSION,
      );
      expect(corrected.report).toMatchObject({ id: CORRECTION_ID, version: 2, status: 'approved' });
      expect(corrected.game).toEqual({ status: 'published', revision: 4 });
    });

    it('replaces the appearances with the new participants and the game result', async () => {
      await correct();

      expect(appearances.replaceForGame).toHaveBeenCalledWith(
        LEAGUE_ID,
        GAME_ID,
        [SECOND_HOME, AWAY_ENTRY].map((entry) => ({
          leagueId: LEAGUE_ID,
          tournamentId: TOURNAMENT_ID,
          gameId: GAME_ID,
          reportId: CORRECTION_ID,
          teamEntryId: entry.teamEntryId,
          rosterEntryId: entry.id,
          playerId: entry.playerId,
          number: entry === SECOND_HOME ? 5 : 2,
          type: 'scoresheet',
          gameDate: '2027-03-07',
        })),
        FAKE_SESSION,
      );
      expect(games.markResultCorrected).toHaveBeenCalledWith(
        expect.objectContaining({ id: GAME_ID, status: 'published' }),
        {
          homeRuns: 6,
          awayRuns: 3,
          inningsPlayed: 7,
          type: 'regular',
          winnerEntryId: HOME_ID,
          reportId: CORRECTION_ID,
          version: 2,
          publishedAt: clock.now(),
        },
        OTHER_USER,
        FAKE_SESSION,
      );
    });

    it('records game.resultCorrected with the parts that changed, never the reason', async () => {
      await correct();

      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_RESULT_CORRECTED,
          actorType: 'user',
          actorId: OTHER_USER,
          requestId: 'req-4',
          organizationId: LEAGUE_ID,
          entityType: 'game',
          entityId: GAME_ID,
          changedFields: ['result', 'participants'],
        },
        FAKE_SESSION,
      );
      expect(JSON.stringify(auditLog.record.mock.calls)).not.toContain('Fake reason');
    });

    it('names only the participants when the score stays', async () => {
      await correct({ ...CORRECTION, result: { ...CORRECTION.result, homeRuns: 5 } });

      expect(auditLog.record).toHaveBeenCalledWith(
        expect.objectContaining({ changedFields: ['participants'] }),
        FAKE_SESSION,
      );
    });

    it('accepts a finished tournament', async () => {
      tournaments.lockUncancelledTournament.mockResolvedValue(buildTournament({ status: 'finished' }));

      expect((await correct()).report.status).toBe('approved');
    });

    it('answers 400 GAME_CORRECTION_UNCHANGED to the same score and participants, writing nothing', async () => {
      const same: CorrectGameReportInput = {
        gameRevision: 3,
        result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular' },
        participants: [
          { teamEntryId: AWAY_ID, rosterEntryId: AWAY_ENTRY.id },
          { teamEntryId: HOME_ID, rosterEntryId: HOME_ENTRY.id },
        ],
        reason: 'Fake reason',
      };

      expect(await errorOf(correct(same))).toMatchObject({
        code: 'GAME_CORRECTION_UNCHANGED',
        status: HttpStatus.BAD_REQUEST,
      });
      expect(repository.supersedeVersion).not.toHaveBeenCalled();
    });

    it('answers 400 GAME_REASON_REQUIRED without a reason, writing nothing', async () => {
      const { reason: _reason, ...withoutReason } = CORRECTION;

      expect(await errorOf(correct(withoutReason))).toMatchObject({
        code: 'GAME_REASON_REQUIRED',
        status: HttpStatus.BAD_REQUEST,
      });
      expect(repository.supersedeVersion).not.toHaveBeenCalled();
    });

    it.each([
      ['a stale game revision', buildGame({ status: 'published', revision: 9 }), 'GAME_REVISION_CONFLICT'],
      ['a submitted game', buildGame({ status: 'submitted', revision: 3 }), 'GAME_STATUS_TRANSITION_INVALID'],
      ['a scheduled game', buildGame({ status: 'scheduled', revision: 3 }), 'GAME_STATUS_TRANSITION_INVALID'],
    ])('answers 409 to %s, writing nothing', async (_case, game, code) => {
      games.findRecord.mockResolvedValue(game);

      expect(await errorOf(correct())).toMatchObject({ code, status: HttpStatus.CONFLICT });
      expect(repository.supersedeVersion).not.toHaveBeenCalled();
    });

    it('answers 404 GAME_REPORT_NOT_FOUND when the latest version is not approved', async () => {
      repository.findLatestVersion.mockResolvedValue(buildDraft(SUBMITTED_VERSION));

      expect((await errorOf(correct())).code).toBe('GAME_REPORT_NOT_FOUND');
    });

    it('checks the roster as it is now: a player released before the game → 409 GAME_PARTICIPANT_INVALID', async () => {
      rosters.findInTeamEntries.mockResolvedValue([
        HOME_ENTRY,
        AWAY_ENTRY,
        { ...SECOND_HOME, status: 'released', to: '2027-03-06' },
      ]);

      expect(await errorOf(correct())).toEqual({
        code: 'GAME_PARTICIPANT_INVALID',
        status: HttpStatus.CONFLICT,
        details: { rosterEntryId: SECOND_HOME.id },
      });
      expect(repository.supersedeVersion).not.toHaveBeenCalled();
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT when the approved version changes before the write', async () => {
      repository.supersedeVersion.mockResolvedValue(null);

      expect((await errorOf(correct())).code).toBe('GAME_REPORT_REVISION_CONFLICT');
      expect(repository.createCorrection).not.toHaveBeenCalled();
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT when the version number is taken', async () => {
      repository.createCorrection.mockRejectedValue(new DuplicateKeyError(['leagueId', 'gameId', 'version']));

      expect((await errorOf(correct())).code).toBe('GAME_REPORT_REVISION_CONFLICT');
      expect(appearances.replaceForGame).not.toHaveBeenCalled();
    });

    it('answers 409 GAME_REPORT_REVISION_CONFLICT when the new appearances collide', async () => {
      appearances.replaceForGame.mockRejectedValue(new DuplicateKeyError(['leagueId', 'gameId', 'playerId']));

      expect((await errorOf(correct())).code).toBe('GAME_REPORT_REVISION_CONFLICT');
      expect(games.markResultCorrected).not.toHaveBeenCalled();
    });
  });

  describe('findReport of a returned game', () => {
    it('shows the comment of the returned version on the new draft', async () => {
      games.findRecord.mockResolvedValue(buildGame({ status: 'returned' }));
      repository.findDraft.mockResolvedValue(buildDraft(DRAFT_OF_SUBMIT));
      repository.findLatestVersion.mockResolvedValue(
        buildDraft({ ...SUBMITTED_VERSION, status: 'returned', reviewComment: 'Fake comment: fix it' }),
      );

      const report = await service.findReport(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, SCORER);

      expect(report).toMatchObject({ status: 'draft', reviewComment: 'Fake comment: fix it' });
    });

    it('adds no comment to the draft of a game that was never returned', async () => {
      repository.findDraft.mockResolvedValue(buildDraft(DRAFT_OF_SUBMIT));

      const report = await service.findReport(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, SCORER);

      expect(report).not.toHaveProperty('reviewComment');
    });
  });

  describe('findParticipants', () => {
    const NOBODY: GameParticipantsCaller = { isBoard: false, readsEveryTeam: false, managedTeamIds: [] };

    beforeEach(() => {
      repository.findApprovedVersion.mockResolvedValue(
        buildDraft({ ...SUBMITTED_VERSION, status: 'approved', participants: buildDraft().participants }),
      );
    });

    it('names every participant to the board', async () => {
      const view = await service.findParticipants(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, {
        ...NOBODY,
        isBoard: true,
        readsEveryTeam: true,
      });

      expect(view.gameId).toBe(GAME_ID);
      expect(view.participants.map(({ player }) => player?.lastName)).toEqual(['Player 01', 'Player 03']);
    });

    it('lets a manager of one of the teams read them, hiding the player linked by CURP', async () => {
      const view = await service.findParticipants(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, {
        ...NOBODY,
        managedTeamIds: [AWAY_TEAM_ID],
      });

      expect(view.participants.map(({ player }) => player === null)).toEqual([false, true]);
    });

    it('lets a scorer of the league read them, hiding the player linked by CURP as for a manager', async () => {
      const view = await service.findParticipants(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, {
        ...NOBODY,
        readsEveryTeam: true,
      });

      expect(view.participants.map(({ player }) => player === null)).toEqual([false, true]);
    });

    it('answers 403 FORBIDDEN to a member without a role that reads teams', async () => {
      const error = await errorOf(service.findParticipants(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, NOBODY));

      expect(error).toMatchObject({ code: 'FORBIDDEN', status: HttpStatus.FORBIDDEN });
      expect(repository.findApprovedVersion).not.toHaveBeenCalled();
    });

    it('answers 403 FORBIDDEN to a manager of another team', async () => {
      const error = await errorOf(
        service.findParticipants(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, {
          ...NOBODY,
          managedTeamIds: ['665f1c2e8a1b2c3d4e5f6d09'],
        }),
      );

      expect(error).toMatchObject({ code: 'FORBIDDEN', status: HttpStatus.FORBIDDEN });
      expect(repository.findApprovedVersion).not.toHaveBeenCalled();
    });

    it('answers 404 GAME_REPORT_NOT_FOUND for a game that is not published', async () => {
      games.findById.mockResolvedValue(buildGameView({ status: 'submitted' }));

      const error = await errorOf(
        service.findParticipants(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { ...NOBODY, readsEveryTeam: true }),
      );

      expect(error).toMatchObject({ code: 'GAME_REPORT_NOT_FOUND', status: HttpStatus.NOT_FOUND });
    });

    it('answers 404 GAME_REPORT_NOT_FOUND for a published game without an approved version', async () => {
      repository.findApprovedVersion.mockResolvedValue(null);

      const error = await errorOf(
        service.findParticipants(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { ...NOBODY, readsEveryTeam: true }),
      );

      expect(error.code).toBe('GAME_REPORT_NOT_FOUND');
    });
  });
});

describe('ReturnGameReportDto', () => {
  function inputOf(body: object) {
    const dto = plainToInstance(ReturnGameReportDto, body);
    return { errors: validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }), dto };
  }

  it('trims the comment', () => {
    const { errors, dto } = inputOf({ gameRevision: 2, reportRevision: 1, comment: '  Fake comment  ' });

    expect(errors).toEqual([]);
    expect(toReturnGameReportInput(dto)).toEqual({ gameRevision: 2, reportRevision: 1, comment: 'Fake comment' });
  });

  it('leaves out a comment of only spaces, so the service answers GAME_REASON_REQUIRED', () => {
    const { errors, dto } = inputOf({ gameRevision: 2, reportRevision: 1, comment: '   ' });

    expect(errors).toEqual([]);
    expect(toReturnGameReportInput(dto)).toEqual({ gameRevision: 2, reportRevision: 1 });
  });

  it('refuses a comment longer than 500 characters', () => {
    const { errors } = inputOf({ gameRevision: 2, reportRevision: 1, comment: 'x'.repeat(501) });

    expect(errors.map(({ property }) => property)).toEqual(['comment']);
  });
});

describe('CorrectGameReportDto', () => {
  const BODY = {
    gameRevision: 3,
    result: { homeRuns: 6, awayRuns: 3, inningsPlayed: 7, type: 'regular' },
    participants: [{ teamEntryId: HOME_ID.toUpperCase(), rosterEntryId: HOME_ENTRY.id, sheetNumber: ' 23/7 ' }],
    reason: '  Fake reason  ',
  };

  function inputOf(body: object) {
    const dto = plainToInstance(CorrectGameReportDto, body);
    return { errors: validateSync(dto, { whitelist: true, forbidNonWhitelisted: true }), dto };
  }

  it('maps a valid body with lowercase ids, a trimmed sheet number and a trimmed reason', () => {
    const { errors, dto } = inputOf(BODY);

    expect(errors).toEqual([]);
    expect(toCorrectGameReportInput(dto)).toEqual({
      gameRevision: 3,
      result: BODY.result,
      participants: [{ teamEntryId: HOME_ID, rosterEntryId: HOME_ENTRY.id, sheetNumber: '23/7' }],
      reason: 'Fake reason',
    });
  });

  it('leaves out a reason of only spaces, so the service answers GAME_REASON_REQUIRED', () => {
    const { errors, dto } = inputOf({ ...BODY, reason: '   ' });

    expect(errors).toEqual([]);
    expect(toCorrectGameReportInput(dto)).not.toHaveProperty('reason');
  });

  it.each([
    ['a reason longer than 300 characters', { reason: 'x'.repeat(301) }, 'reason'],
    ['no game revision', { gameRevision: undefined }, 'gameRevision'],
    ['the draft revision', { revision: 1 }, 'revision'],
    ['runs above 99', { result: { ...BODY.result, homeRuns: 100 } }, 'result'],
  ])('refuses %s', (_case, change, property) => {
    const { errors } = inputOf({ ...BODY, ...change });

    expect(errors.map((error) => error.property)).toContain(property);
  });
});

describe('SaveGameReportDraftDto', () => {
  const BODY = {
    result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular' },
    participants: [{ teamEntryId: HOME_ID.toUpperCase(), rosterEntryId: HOME_ENTRY.id, sheetNumber: ' 23/7 ' }],
  };

  function constraintsOf(body: object): string[] {
    const errors = validateSync(plainToInstance(SaveGameReportDraftDto, body));
    const walk = (list: typeof errors): string[] =>
      list.flatMap((error) => [...Object.keys(error.constraints ?? {}), ...walk(error.children ?? [])]);
    return walk(errors);
  }

  it('maps a valid body with lowercase ids, a trimmed sheet number and revision 0 when absent', () => {
    const dto = plainToInstance(SaveGameReportDraftDto, BODY);

    expect(validateSync(dto)).toEqual([]);
    expect(toSaveGameReportDraftInput(dto)).toEqual({
      revision: 0,
      result: BODY.result,
      participants: [{ teamEntryId: HOME_ID, rosterEntryId: HOME_ENTRY.id, sheetNumber: '23/7' }],
    });
  });

  it.each([
    ['runs above 99', { result: { ...BODY.result, homeRuns: 100 } }, 'max'],
    ['negative runs', { result: { ...BODY.result, awayRuns: -1 } }, 'min'],
    ['decimal runs', { result: { ...BODY.result, awayRuns: 1.5 } }, 'isInt'],
    ['zero innings', { result: { ...BODY.result, inningsPlayed: 0 } }, 'min'],
    ['21 innings', { result: { ...BODY.result, inningsPlayed: 21 } }, 'max'],
    ['a rain-shortened result', { result: { ...BODY.result, type: 'rainShortened' } }, 'isIn'],
    ['a forfeit', { result: { ...BODY.result, type: 'forfeit' } }, 'isIn'],
    [
      'a sheet number of 11 characters',
      { participants: [{ ...BODY.participants[0], sheetNumber: '12345678901' }] },
      'maxLength',
    ],
    ['a blank sheet number', { participants: [{ ...BODY.participants[0], sheetNumber: '  ' }] }, 'isNotEmpty'],
    ['a participant without a roster entry', { participants: [{ teamEntryId: HOME_ID }] }, 'isMongoId'],
    ['a negative revision', { revision: -1 }, 'min'],
  ])('rejects %s', (_case, change, constraint) => {
    expect(constraintsOf({ ...BODY, ...change })).toContain(constraint);
  });

  it('maps the response without stored fields', () => {
    const response = toGameReportResponse({
      ...buildDraft(),
      participants: [{ teamEntryId: HOME_ID, rosterEntryId: HOME_ENTRY.id, number: 1, player: null }],
    });

    expect(Object.keys(response).sort()).toEqual(
      ['gameId', 'id', 'participants', 'result', 'revision', 'status', 'updatedAt'].sort(),
    );
    expect(response.updatedAt).toBe(AT.toISOString());
  });
});
