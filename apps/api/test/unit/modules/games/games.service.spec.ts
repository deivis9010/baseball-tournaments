import {
  DEFAULT_TOURNAMENT_SETTINGS,
  type GameStatus,
  TOURNAMENT_STATUSES,
} from '@baseball-tournaments/contracts/baseball';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import type { Page, PageRequest } from '../../../../src/common/database/page';
import { AppError } from '../../../../src/common/errors/app-error';
import { Clock } from '../../../../src/common/time/clock';
import type { AuditContext } from '../../../../src/core/audit-log/audit-actor';
import { AuditLogService } from '../../../../src/core/audit-log/audit-log.service';
import type { AuditLogEntry, AuditLogRecord } from '../../../../src/core/audit-log/audit-log.types';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { GamesRepository } from '../../../../src/modules/games/games.repository';
import { GamesService } from '../../../../src/modules/games/games.service';
import type {
  CreateGameData,
  CreateGameInput,
  GameChangeRecord,
  GameConflict,
  GameListFilter,
  GameUmpireConflict,
  GameRecord,
  ChangeGameStatusInput,
  GameSchedule,
  UpdateGameInput,
} from '../../../../src/modules/games/games.types';
import { BASEBALL_AUDIT_ACTIONS } from '../../../../src/modules/league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../../../../src/modules/league/baseball-errors';
import { LeagueContextService } from '../../../../src/modules/league/league-context.service';
import { TeamEntriesService } from '../../../../src/modules/team-entries/team-entries.service';
import type { TeamEntryView } from '../../../../src/modules/team-entries/team-entries.types';
import { TournamentsService } from '../../../../src/modules/tournaments/tournaments.service';
import type { TournamentRecord } from '../../../../src/modules/tournaments/tournaments.types';
import { OrganizationsService } from '../../../../src/core/organizations/organizations.service';
import type { PublicAccountRecord } from '../../../../src/core/organizations/organizations.types';
import { UmpiresService } from '../../../../src/modules/umpires/umpires.service';
import type { UmpireRecord } from '../../../../src/modules/umpires/umpires.types';
import { VenuesService } from '../../../../src/modules/venues/venues.service';
import type { VenueRecord } from '../../../../src/modules/venues/venues.types';
import { FakeClock } from '../../../helpers/fake-clock';

const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a71';
const TOURNAMENT_ID = '665f1c2e8a1b2c3d4e5f6a72';
const HOME_ID = '665f1c2e8a1b2c3d4e5f6a73';
const AWAY_ID = '665f1c2e8a1b2c3d4e5f6a74';
const VENUE_ID = '665f1c2e8a1b2c3d4e5f6a75';
const GAME_ID = '665f1c2e8a1b2c3d4e5f6a76';
const CLASHING_GAME_ID = '665f1c2e8a1b2c3d4e5f6a79';
const OTHER_TOURNAMENT_ID = '665f1c2e8a1b2c3d4e5f6a7a';
const CREATED_AT = new Date('2027-01-15T10:00:00.000Z');
const CHANGED_AT = new Date('2027-03-01T18:30:00.000Z');
const THIRD_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const OTHER_VENUE_ID = '665f1c2e8a1b2c3d4e5f6a7c';
const REASON = 'Fake reason: field maintenance';
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID }, requestId: 'fake-request-1' };

const INPUT = {
  homeEntryId: HOME_ID,
  awayEntryId: AWAY_ID,
  startDate: '2027-03-07',
  startTime: '10:00',
  venueId: VENUE_ID,
} satisfies CreateGameInput;

function buildTournament(): TournamentRecord {
  return {
    id: TOURNAMENT_ID,
    leagueId: LEAGUE_ID,
    seasonId: '665f1c2e8a1b2c3d4e5f6a77',
    categoryId: '665f1c2e8a1b2c3d4e5f6a78',
    name: 'Fake Tournament',
    slug: 'fake-tournament',
    sport: 'baseball',
    status: TOURNAMENT_STATUSES.ACTIVE,
    startsOn: '2027-03-01',
    endsOn: '2027-07-31',
    settings: DEFAULT_TOURNAMENT_SETTINGS,
    changeHistory: [],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

function buildSide(id: string, name: string): TeamEntryView {
  return {
    id,
    leagueId: LEAGUE_ID,
    tournamentId: TOURNAMENT_ID,
    teamId: `${id.slice(0, 22)}ff`,
    joinedOn: '2027-01-15',
    status: 'active',
    team: {
      id: `${id.slice(0, 22)}ff`,
      name,
      slug: name.toLowerCase().replace(' ', '-'),
      colors: { primary: '#aa0000' },
    },
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

function buildVenue(overrides: Partial<VenueRecord> = {}): VenueRecord {
  return {
    id: VENUE_ID,
    leagueId: LEAGUE_ID,
    name: 'Fake Ballpark',
    active: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

const UMPIRE_A = '665f1c2e8a1b2c3d4e5f6a81';
const UMPIRE_B = '665f1c2e8a1b2c3d4e5f6a82';
const UMPIRE_C = '665f1c2e8a1b2c3d4e5f6a83';
const BUSY_DETAILS = {
  gameId: '665f1c2e8a1b2c3d4e5f6a79',
  tournamentId: '665f1c2e8a1b2c3d4e5f6a7a',
  umpireId: UMPIRE_A,
};

function buildUmpire(id: string, overrides: Partial<UmpireRecord> = {}): UmpireRecord {
  return {
    id,
    leagueId: LEAGUE_ID,
    name: `Fake Umpire ${id.slice(-2)}`,
    active: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function buildGame(data: CreateGameData): GameRecord {
  return {
    id: GAME_ID,
    ...data,
    status: 'scheduled',
    revision: 1,
    changeHistory: [],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

/** The stored game the edits start from: `INPUT` at 10:00 league time, at revision 3. */
function buildStoredGame(overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    ...buildGame({
      leagueId: LEAGUE_ID,
      tournamentId: TOURNAMENT_ID,
      homeEntryId: HOME_ID,
      awayEntryId: AWAY_ID,
      venueId: VENUE_ID,
      startsAt: new Date('2027-03-07T16:00:00.000Z'),
      umpireIds: [],
    }),
    revision: 3,
    ...overrides,
  };
}

async function errorOf(operation: Promise<unknown>): Promise<unknown> {
  return operation.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('GamesService', () => {
  /** Names of the collaborators the service called, in call order. */
  let calls: string[];
  let repository: jest.Mocked<
    Pick<
      GamesRepository,
      'create' | 'update' | 'findById' | 'findPage' | 'findTeamConflict' | 'findVenueConflict' | 'findUmpireConflict'
    >
  >;
  let leagueContext: jest.Mocked<Pick<LeagueContextService, 'assertLeagueExists'>>;
  let tournaments: jest.Mocked<Pick<TournamentsService, 'lockOpenTournament' | 'findById'>>;
  let entries: jest.Mocked<Pick<TeamEntriesService, 'findViews'>>;
  let venues: jest.Mocked<Pick<VenuesService, 'lockActiveVenue' | 'findByIds'>>;
  let umpires: jest.Mocked<Pick<UmpiresService, 'lockActiveUmpire' | 'lockUmpire' | 'findByIds'>>;
  let organizations: jest.Mocked<Pick<OrganizationsService, 'hasActiveMembership' | 'findAccounts'>>;
  let auditLog: jest.Mocked<Pick<AuditLogService, 'record'>>;
  let service: GamesService;

  function track<T>(name: string, value: T): Promise<T> {
    calls.push(name);
    return Promise.resolve(value);
  }

  beforeEach(async () => {
    calls = [];
    repository = {
      create: jest.fn((data: CreateGameData, _session?: ClientSession) => track('create', buildGame(data))),
      update: jest.fn(
        (
          _leagueId: string,
          _tournamentId: string,
          _id: string,
          revision: number,
          schedule: GameSchedule,
          changes: readonly GameChangeRecord[],
          _session?: ClientSession,
        ) =>
          track<GameRecord | null>('update', {
            ...buildStoredGame(),
            ...schedule,
            revision: revision + 1,
            changeHistory: [...changes],
          }),
      ),
      findById: jest.fn((_leagueId: string, _tournamentId: string, _id: string, _session?: ClientSession) =>
        track<GameRecord | null>('findGame', null),
      ),
      findPage: jest.fn((_leagueId: string, _tournamentId: string, _filter: GameListFilter, _request: PageRequest) =>
        track<Page<GameRecord>>('findPage', { items: [], total: 0 }),
      ),
      findTeamConflict: jest.fn(() => track<GameConflict | null>('teamConflict', null)),
      findVenueConflict: jest.fn(() => track<GameConflict | null>('venueConflict', null)),
      findUmpireConflict: jest.fn(() => track<GameUmpireConflict | null>('umpireConflict', null)),
    };
    leagueContext = { assertLeagueExists: jest.fn(() => track('league', undefined)) };
    tournaments = {
      lockOpenTournament: jest.fn(() => track('tournament', buildTournament())),
      findById: jest.fn(() => track('tournament', buildTournament())),
    };
    entries = {
      findViews: jest.fn(() => track('entries', [buildSide(HOME_ID, 'Fake Lions'), buildSide(AWAY_ID, 'Fake Bears')])),
    };
    venues = {
      lockActiveVenue: jest.fn(() => track('venue', buildVenue())),
      findByIds: jest.fn(() => track('venues', [buildVenue()])),
    };
    umpires = {
      lockActiveUmpire: jest.fn((_leagueId: string, id: string, _session: ClientSession) =>
        track(`lockActiveUmpire:${id}`, buildUmpire(id)),
      ),
      lockUmpire: jest.fn((_leagueId: string, id: string, _session: ClientSession) =>
        track(`lockUmpire:${id}`, buildUmpire(id)),
      ),
      findByIds: jest.fn((_leagueId: string, ids: readonly string[], _session?: ClientSession) =>
        track(
          'umpires',
          ids.map((id) => buildUmpire(id)),
        ),
      ),
    };
    organizations = {
      hasActiveMembership: jest.fn(
        (_organizationId: string, _userId: string, _role: string, _session?: ClientSession) =>
          track('scorerCheck', true),
      ),
      findAccounts: jest.fn((ids: readonly string[], _session?: ClientSession) =>
        track(
          'accounts',
          ids.map((id): PublicAccountRecord => ({
            id,
            email: 'fake.scorer@example.test',
            displayName: 'Fake Scorer Uno',
            active: true,
          })),
        ),
      ),
    };
    auditLog = {
      record: jest.fn((entry: AuditLogEntry) =>
        track<AuditLogRecord>('audit', { ...entry, id: GAME_ID, at: CREATED_AT }),
      ),
    };
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        GamesService,
        { provide: GamesRepository, useValue: repository },
        { provide: LeagueContextService, useValue: leagueContext },
        { provide: TournamentsService, useValue: tournaments },
        { provide: TeamEntriesService, useValue: entries },
        { provide: VenuesService, useValue: venues },
        { provide: UmpiresService, useValue: umpires },
        { provide: OrganizationsService, useValue: organizations },
        { provide: AuditLogService, useValue: auditLog },
        { provide: TransactionRunner, useValue: transactions },
        { provide: Clock, useValue: new FakeClock(CHANGED_AT) },
      ],
    }).compile();
    service = moduleRef.get(GamesService);
  });

  describe('create', () => {
    it('checks league, tournament, entries, venue, team and venue clashes in order, stores the instant and records game.created', async () => {
      const result = await service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT);

      expect(calls).toEqual([
        'league',
        'tournament',
        'entries',
        'venue',
        'teamConflict',
        'venueConflict',
        'create',
        'audit',
      ]);
      expect(tournaments.lockOpenTournament).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);
      expect(entries.findViews).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, [HOME_ID, AWAY_ID], FAKE_SESSION);
      expect(venues.lockActiveVenue).toHaveBeenCalledWith(LEAGUE_ID, VENUE_ID, FAKE_SESSION);
      expect(repository.create).toHaveBeenCalledWith(
        {
          leagueId: LEAGUE_ID,
          tournamentId: TOURNAMENT_ID,
          homeEntryId: HOME_ID,
          awayEntryId: AWAY_ID,
          venueId: VENUE_ID,
          startsAt: new Date('2027-03-07T16:00:00.000Z'),
          umpireIds: [],
        },
        FAKE_SESSION,
      );
      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_CREATED,
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'game',
          entityId: GAME_ID,
          changedFields: ['tournamentId', 'homeEntryId', 'awayEntryId', 'venueId', 'startsAt', 'status'],
        },
        FAKE_SESSION,
      );
      expect(result).toMatchObject({
        home: { entryId: HOME_ID, team: { name: 'Fake Lions' } },
        away: { entryId: AWAY_ID, team: { name: 'Fake Bears' } },
        venue: { id: VENUE_ID, name: 'Fake Ballpark' },
      });
    });

    it('answers 400 VALIDATION_FAILED on startDate for a date that does not exist, before any read', async () => {
      const error = await errorOf(
        service.create(LEAGUE_ID, TOURNAMENT_ID, { ...INPUT, startDate: '2027-02-29' }, CONTEXT),
      );

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({
        code: 'VALIDATION_FAILED',
        status: HttpStatus.BAD_REQUEST,
        details: { fields: [{ field: 'startDate', constraints: ['isCalendarDate'] }] },
      });
      expect(calls).toEqual([]);
    });

    it('stops at the league before locking the tournament', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(BASEBALL_ERRORS.TOURNAMENT_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT));

      expect(tournaments.lockOpenTournament).not.toHaveBeenCalled();
    });

    it('stops at the tournament lock before reading the entries', async () => {
      tournaments.lockOpenTournament.mockRejectedValue(
        new AppError(BASEBALL_ERRORS.TOURNAMENT_CLOSED, HttpStatus.CONFLICT),
      );

      const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT));

      expect(error).toMatchObject({ code: 'TOURNAMENT_CLOSED' });
      expect(entries.findViews).not.toHaveBeenCalled();
    });

    it('answers 400 GAME_TEAMS_SAME after the tournament and before reading the entries', async () => {
      const error = await errorOf(
        service.create(LEAGUE_ID, TOURNAMENT_ID, { ...INPUT, awayEntryId: HOME_ID }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'GAME_TEAMS_SAME', status: HttpStatus.BAD_REQUEST });
      expect(calls).toEqual(['league', 'tournament']);
    });

    it('answers 400 GAME_DATE_OUTSIDE_TOURNAMENT before reading the entries', async () => {
      const error = await errorOf(
        service.create(LEAGUE_ID, TOURNAMENT_ID, { ...INPUT, startDate: '2027-08-01' }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'GAME_DATE_OUTSIDE_TOURNAMENT', status: HttpStatus.BAD_REQUEST });
      expect(calls).toEqual(['league', 'tournament']);
    });

    it('answers 404 TEAM_ENTRY_NOT_FOUND when an entry is not in the tournament, before locking the venue', async () => {
      entries.findViews.mockResolvedValue([buildSide(HOME_ID, 'Fake Lions')]);

      const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT));

      expect(error).toMatchObject({ code: 'TEAM_ENTRY_NOT_FOUND', status: HttpStatus.NOT_FOUND });
      expect(venues.lockActiveVenue).not.toHaveBeenCalled();
    });

    it('stores nothing and records nothing when the venue is inactive', async () => {
      venues.lockActiveVenue.mockRejectedValue(new AppError(BASEBALL_ERRORS.VENUE_INACTIVE, HttpStatus.CONFLICT));

      const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT));

      expect(error).toMatchObject({ code: 'VENUE_INACTIVE' });
      expect(repository.create).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });
  });

  describe('double booking', () => {
    const WINDOW = {
      after: new Date('2027-03-07T14:00:00.000Z'),
      before: new Date('2027-03-07T18:00:00.000Z'),
    };

    it('looks for a clash of either entry in the tournament and of the venue in the league, 120 minutes around', async () => {
      await service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT);

      expect(repository.findTeamConflict).toHaveBeenCalledWith(
        LEAGUE_ID,
        TOURNAMENT_ID,
        [HOME_ID, AWAY_ID],
        WINDOW,
        FAKE_SESSION,
        undefined,
      );
      expect(repository.findVenueConflict).toHaveBeenCalledWith(LEAGUE_ID, VENUE_ID, WINDOW, FAKE_SESSION, undefined);
    });

    it('answers 409 GAME_TEAM_BUSY with the clashing game before looking at the venue, and stores nothing', async () => {
      repository.findTeamConflict.mockResolvedValue({ id: CLASHING_GAME_ID, tournamentId: TOURNAMENT_ID });

      const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({
        code: 'GAME_TEAM_BUSY',
        status: HttpStatus.CONFLICT,
        details: { gameId: CLASHING_GAME_ID, tournamentId: TOURNAMENT_ID },
      });
      expect(repository.findVenueConflict).not.toHaveBeenCalled();
      expect(repository.create).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 409 GAME_VENUE_BUSY with the clashing game and its tournament, and stores nothing', async () => {
      repository.findVenueConflict.mockResolvedValue({ id: CLASHING_GAME_ID, tournamentId: OTHER_TOURNAMENT_ID });

      const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT));

      expect(error).toMatchObject({
        code: 'GAME_VENUE_BUSY',
        status: HttpStatus.CONFLICT,
        details: { gameId: CLASHING_GAME_ID, tournamentId: OTHER_TOURNAMENT_ID },
      });
      expect(repository.create).not.toHaveBeenCalled();
    });

    it('does not look for clashes when the venue is inactive', async () => {
      venues.lockActiveVenue.mockRejectedValue(new AppError(BASEBALL_ERRORS.VENUE_INACTIVE, HttpStatus.CONFLICT));

      await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT));

      expect(repository.findTeamConflict).not.toHaveBeenCalled();
      expect(repository.findVenueConflict).not.toHaveBeenCalled();
    });

    it('maps a duplicate key of the venue and start index to 409 GAME_VENUE_BUSY without details', async () => {
      repository.create.mockRejectedValue(new DuplicateKeyError(['leagueId', 'venueId', 'startsAt']));

      const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'GAME_VENUE_BUSY', status: HttpStatus.CONFLICT });
      expect(error).toHaveProperty('details', undefined);
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('rethrows a duplicate key of another index as it is, not as GAME_VENUE_BUSY', async () => {
      const duplicate = new DuplicateKeyError(['_id']);
      repository.create.mockRejectedValue(duplicate);

      const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT));

      expect(error).toBe(duplicate);
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('lets any other write error through as it is', async () => {
      const failure = new Error('fake write failure');
      repository.create.mockRejectedValue(failure);

      const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT));

      expect(error).toBe(failure);
    });
  });

  describe('update', () => {
    const MOVE: UpdateGameInput = { revision: 3, start: { date: '2027-03-07', time: '12:00' }, reason: REASON };

    beforeEach(() => {
      repository.findById.mockImplementation(() => track<GameRecord | null>('findGame', buildStoredGame()));
    });

    it('checks league, tournament, game, entries, venue and clashes in order, then writes and audits once', async () => {
      const result = await service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, CONTEXT);

      expect(calls).toEqual([
        'league',
        'tournament',
        'findGame',
        'entries',
        'venue',
        'teamConflict',
        'venueConflict',
        'update',
        'audit',
      ]);
      expect(result).toMatchObject({ revision: 4, startsAt: new Date('2027-03-07T18:00:00.000Z') });
    });

    it('stores one history item per changed field with the instant of the clock, the caller and the reason', async () => {
      await service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, CONTEXT);

      expect(repository.update).toHaveBeenCalledWith(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        3,
        {
          startsAt: new Date('2027-03-07T18:00:00.000Z'),
          venueId: VENUE_ID,
          homeEntryId: HOME_ID,
          awayEntryId: AWAY_ID,
        },
        [
          {
            field: 'startsAt',
            from: '2027-03-07T16:00:00.000Z',
            to: '2027-03-07T18:00:00.000Z',
            at: CHANGED_AT,
            actorId: ACTOR_ID,
            reason: REASON,
          },
        ],
        FAKE_SESSION,
      );
    });

    it('records game.updated with the changed field names only, never the reason', async () => {
      await service.update(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        { revision: 3, homeEntryId: AWAY_ID, awayEntryId: HOME_ID, reason: REASON },
        CONTEXT,
      );

      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.GAME_UPDATED,
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'game',
          entityId: GAME_ID,
          changedFields: ['homeEntryId', 'awayEntryId'],
        },
        FAKE_SESSION,
      );
    });

    it('answers 400 VALIDATION_FAILED on startDate for a date that does not exist, before any read', async () => {
      const error = await errorOf(
        service.update(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { ...MOVE, start: { date: '2027-02-29', time: '10:00' } },
          CONTEXT,
        ),
      );

      expect(error).toMatchObject({
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'startDate', constraints: ['isCalendarDate'] }] },
      });
      expect(calls).toEqual([]);
    });

    it('stops at the tournament lock before reading the game', async () => {
      tournaments.lockOpenTournament.mockRejectedValue(
        new AppError(BASEBALL_ERRORS.TOURNAMENT_CLOSED, HttpStatus.CONFLICT),
      );

      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, CONTEXT));

      expect(error).toMatchObject({ code: 'TOURNAMENT_CLOSED' });
      expect(repository.findById).not.toHaveBeenCalled();
    });

    it('answers 404 GAME_NOT_FOUND for a game that is not in the tournament', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, CONTEXT));

      expect(error).toMatchObject({ code: 'GAME_NOT_FOUND', status: HttpStatus.NOT_FOUND });
      expect(repository.findById).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, FAKE_SESSION);
    });

    it('answers 409 GAME_REVISION_CONFLICT before GAME_CANCELLED for a stale revision of a cancelled game', async () => {
      repository.findById.mockResolvedValue(buildStoredGame({ status: 'cancelled', revision: 4 }));

      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, CONTEXT));

      expect(error).toMatchObject({ code: 'GAME_REVISION_CONFLICT', status: HttpStatus.CONFLICT });
    });

    it('answers 409 GAME_REVISION_CONFLICT for an older revision even when nothing changes', async () => {
      const error = await errorOf(
        service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 2, venueId: VENUE_ID }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('answers 409 GAME_CANCELLED for a cancelled game at the current revision', async () => {
      repository.findById.mockResolvedValue(buildStoredGame({ status: 'cancelled' }));

      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, CONTEXT));

      expect(error).toMatchObject({ code: 'GAME_CANCELLED', status: HttpStatus.CONFLICT });
      expect(entries.findViews).not.toHaveBeenCalled();
    });

    it('returns the game as it is for fields equal to the stored ones, writing and auditing nothing', async () => {
      const result = await service.update(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        { revision: 3, start: { date: '2027-03-07', time: '10:00' }, venueId: VENUE_ID, reason: REASON },
        CONTEXT,
      );

      expect(result).toMatchObject({ id: GAME_ID, revision: 3, changeHistory: [] });
      expect(repository.update).not.toHaveBeenCalled();
      expect(venues.lockActiveVenue).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 400 GAME_REASON_REQUIRED for a real change without a reason, before the rules', async () => {
      const error = await errorOf(
        service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, awayEntryId: HOME_ID }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'GAME_REASON_REQUIRED', status: HttpStatus.BAD_REQUEST });
      expect(calls).toEqual(['league', 'tournament', 'findGame']);
    });

    it('answers 400 GAME_TEAMS_SAME for the resulting sides before reading the entries', async () => {
      const error = await errorOf(
        service.update(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, awayEntryId: HOME_ID, reason: REASON },
          CONTEXT,
        ),
      );

      expect(error).toMatchObject({ code: 'GAME_TEAMS_SAME', status: HttpStatus.BAD_REQUEST });
      expect(entries.findViews).not.toHaveBeenCalled();
    });

    it('answers 400 GAME_DATE_OUTSIDE_TOURNAMENT for a new date after the tournament', async () => {
      const error = await errorOf(
        service.update(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { ...MOVE, start: { date: '2027-08-01', time: '10:00' } },
          CONTEXT,
        ),
      );

      expect(error).toMatchObject({ code: 'GAME_DATE_OUTSIDE_TOURNAMENT' });
    });

    it('lets a game left outside a shortened tournament change only its venue or teams', async () => {
      tournaments.lockOpenTournament.mockResolvedValue({ ...buildTournament(), endsOn: '2027-03-05' });
      entries.findViews.mockResolvedValue([buildSide(AWAY_ID, 'Fake Bears'), buildSide(HOME_ID, 'Fake Lions')]);
      venues.lockActiveVenue.mockResolvedValue(buildVenue({ id: OTHER_VENUE_ID }));

      const venueOnly = await service.update(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        { revision: 3, venueId: OTHER_VENUE_ID, reason: REASON },
        CONTEXT,
      );
      const teamsOnly = await service.update(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        { revision: 3, homeEntryId: AWAY_ID, awayEntryId: HOME_ID, reason: REASON },
        CONTEXT,
      );

      expect(venueOnly).toMatchObject({ venueId: OTHER_VENUE_ID });
      expect(teamsOnly).toMatchObject({ homeEntryId: AWAY_ID, awayEntryId: HOME_ID });
    });

    it('answers 400 GAME_DATE_OUTSIDE_TOURNAMENT when the start of a game outside a shortened tournament moves but stays outside', async () => {
      tournaments.lockOpenTournament.mockResolvedValue({ ...buildTournament(), endsOn: '2027-03-05' });

      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, CONTEXT));

      expect(error).toMatchObject({ code: 'GAME_DATE_OUTSIDE_TOURNAMENT', status: HttpStatus.BAD_REQUEST });
      expect(entries.findViews).not.toHaveBeenCalled();
    });

    it('answers 404 TEAM_ENTRY_NOT_FOUND for a new side that is not in the tournament', async () => {
      entries.findViews.mockResolvedValue([buildSide(HOME_ID, 'Fake Lions')]);

      const error = await errorOf(
        service.update(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, awayEntryId: THIRD_ID, reason: REASON },
          CONTEXT,
        ),
      );

      expect(error).toMatchObject({ code: 'TEAM_ENTRY_NOT_FOUND', status: HttpStatus.NOT_FOUND });
      expect(entries.findViews).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, [HOME_ID, THIRD_ID], FAKE_SESSION);
    });

    it('locks the new venue, and checks only the venue clash when only the venue changes', async () => {
      venues.lockActiveVenue.mockImplementation(() => track('venue', buildVenue({ id: OTHER_VENUE_ID })));

      await service.update(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        { revision: 3, venueId: OTHER_VENUE_ID, reason: REASON },
        CONTEXT,
      );

      expect(venues.lockActiveVenue).toHaveBeenCalledWith(LEAGUE_ID, OTHER_VENUE_ID, FAKE_SESSION);
      expect(repository.findTeamConflict).not.toHaveBeenCalled();
      expect(repository.findVenueConflict).toHaveBeenCalledWith(
        LEAGUE_ID,
        OTHER_VENUE_ID,
        { after: new Date('2027-03-07T14:00:00.000Z'), before: new Date('2027-03-07T18:00:00.000Z') },
        FAKE_SESSION,
        GAME_ID,
      );
    });

    it('locks the venue again when only the start moves, and checks both clashes without the game itself', async () => {
      await service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, CONTEXT);

      const window = { after: new Date('2027-03-07T16:00:00.000Z'), before: new Date('2027-03-07T20:00:00.000Z') };
      expect(venues.lockActiveVenue).toHaveBeenCalledWith(LEAGUE_ID, VENUE_ID, FAKE_SESSION);
      expect(repository.findTeamConflict).toHaveBeenCalledWith(
        LEAGUE_ID,
        TOURNAMENT_ID,
        [HOME_ID, AWAY_ID],
        window,
        FAKE_SESSION,
        GAME_ID,
      );
      expect(repository.findVenueConflict).toHaveBeenCalledWith(LEAGUE_ID, VENUE_ID, window, FAKE_SESSION, GAME_ID);
    });

    it('neither locks the venue nor checks its clash when only a team changes', async () => {
      entries.findViews.mockResolvedValue([buildSide(HOME_ID, 'Fake Lions'), buildSide(THIRD_ID, 'Fake Owls')]);

      const result = await service.update(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        { revision: 3, awayEntryId: THIRD_ID, reason: REASON },
        CONTEXT,
      );

      expect(venues.lockActiveVenue).not.toHaveBeenCalled();
      expect(repository.findVenueConflict).not.toHaveBeenCalled();
      expect(repository.findTeamConflict).toHaveBeenCalled();
      expect(venues.findByIds).toHaveBeenCalledWith(LEAGUE_ID, [VENUE_ID]);
      expect(result).toMatchObject({ away: { entryId: THIRD_ID, team: { name: 'Fake Owls' } } });
    });

    it('does not check clashes for a postponed game, and does not change its status', async () => {
      repository.findById.mockResolvedValue(buildStoredGame({ status: 'postponed' }));

      await service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, CONTEXT);

      expect(venues.lockActiveVenue).toHaveBeenCalled();
      expect(repository.findTeamConflict).not.toHaveBeenCalled();
      expect(repository.findVenueConflict).not.toHaveBeenCalled();
      expect(repository.update.mock.calls[0]?.[4]).not.toHaveProperty('status');
    });

    it('answers 409 GAME_TEAM_BUSY with the clashing game and writes nothing', async () => {
      repository.findTeamConflict.mockResolvedValue({ id: CLASHING_GAME_ID, tournamentId: TOURNAMENT_ID });

      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, CONTEXT));

      expect(error).toMatchObject({
        code: 'GAME_TEAM_BUSY',
        details: { gameId: CLASHING_GAME_ID, tournamentId: TOURNAMENT_ID },
      });
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('answers 409 GAME_REVISION_CONFLICT when the conditional update finds a newer revision', async () => {
      repository.update.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, CONTEXT));

      expect(error).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('maps a duplicate key of the venue and start index to 409 GAME_VENUE_BUSY', async () => {
      repository.update.mockRejectedValue(new DuplicateKeyError(['leagueId', 'venueId', 'startsAt']));

      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, CONTEXT));

      expect(error).toMatchObject({ code: 'GAME_VENUE_BUSY', status: HttpStatus.CONFLICT });
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('refuses a caller that is not a user, before any read', async () => {
      const error = await errorOf(
        service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, MOVE, { actor: { type: 'system' } }),
      );

      expect(error).not.toBeInstanceOf(AppError);
      expect(calls).toEqual([]);
    });
  });

  describe('changeStatus', () => {
    const RESCHEDULE: ChangeGameStatusInput = {
      revision: 3,
      status: 'scheduled',
      start: { date: '2027-03-14', time: '10:00' },
      reason: REASON,
    };

    beforeEach(() => {
      repository.findById.mockImplementation(() => track<GameRecord | null>('findGame', buildStoredGame()));
    });

    function storedWith(status: GameStatus): void {
      repository.findById.mockResolvedValue(buildStoredGame({ status }));
    }

    it.each([
      ['scheduled', 'postponed', true],
      ['scheduled', 'cancelled', true],
      ['scheduled', 'scheduled', false],
      ['postponed', 'scheduled', true],
      ['postponed', 'cancelled', true],
      ['postponed', 'postponed', false],
      ['cancelled', 'scheduled', false],
      ['cancelled', 'postponed', false],
      ['cancelled', 'cancelled', false],
    ] as const)('moves a %s game to %s: %s', async (from, to, allowed) => {
      storedWith(from);
      const input: ChangeGameStatusInput =
        to === 'scheduled' ? { ...RESCHEDULE } : { revision: 3, status: to, reason: REASON };

      const outcome = await service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, input, CONTEXT).then(
        () => 'ok',
        (error: unknown) => error,
      );

      if (allowed) {
        expect(outcome).toBe('ok');
      } else {
        expect(outcome).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID', status: HttpStatus.CONFLICT });
        expect(repository.update).not.toHaveBeenCalled();
      }
    });

    it('postpones without touching the start, the venue or any slot, and records the target status', async () => {
      await service.changeStatus(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        { revision: 3, status: 'postponed', reason: REASON },
        CONTEXT,
      );

      expect(calls).toEqual(['league', 'tournament', 'findGame', 'entries', 'update', 'audit', 'venues']);
      expect(repository.update).toHaveBeenCalledWith(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        3,
        expect.objectContaining({ status: 'postponed', startsAt: new Date('2027-03-07T16:00:00.000Z') }),
        [{ field: 'status', from: 'scheduled', to: 'postponed', at: CHANGED_AT, actorId: ACTOR_ID, reason: REASON }],
        FAKE_SESSION,
      );
      expect(auditLog.record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: BASEBALL_AUDIT_ACTIONS.GAME_STATUS_CHANGED,
          changedFields: ['status'],
          reason: 'postponed',
        }),
        FAKE_SESSION,
      );
    });

    it('reschedules after every rule of scheduling, with status, start and venue items in that order', async () => {
      storedWith('postponed');
      venues.lockActiveVenue.mockImplementation(() => track('venue', buildVenue({ id: OTHER_VENUE_ID })));

      await service.changeStatus(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        { ...RESCHEDULE, venueId: OTHER_VENUE_ID },
        CONTEXT,
      );

      expect(calls).toEqual([
        'league',
        'tournament',
        'entries',
        'venue',
        'teamConflict',
        'venueConflict',
        'update',
        'audit',
      ]);
      const window = { after: new Date('2027-03-14T14:00:00.000Z'), before: new Date('2027-03-14T18:00:00.000Z') };
      expect(repository.findVenueConflict).toHaveBeenCalledWith(
        LEAGUE_ID,
        OTHER_VENUE_ID,
        window,
        FAKE_SESSION,
        GAME_ID,
      );
      expect(repository.update.mock.calls[0]?.[5].map(({ field, from, to }) => ({ field, from, to }))).toEqual([
        { field: 'status', from: 'postponed', to: 'scheduled' },
        { field: 'startsAt', from: '2027-03-07T16:00:00.000Z', to: '2027-03-14T16:00:00.000Z' },
        { field: 'venueId', from: VENUE_ID, to: OTHER_VENUE_ID },
      ]);
      expect(repository.update.mock.calls[0]?.[4]).toMatchObject({ status: 'scheduled', venueId: OTHER_VENUE_ID });
    });

    it('keeps the venue of a rescheduled game when none is sent, and locks it', async () => {
      storedWith('postponed');

      await service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, RESCHEDULE, CONTEXT);

      expect(venues.lockActiveVenue).toHaveBeenCalledWith(LEAGUE_ID, VENUE_ID, FAKE_SESSION);
      expect(repository.update.mock.calls[0]?.[5].map(({ field }) => field)).toEqual(['status', 'startsAt']);
    });

    it('checks the revision before the transition', async () => {
      storedWith('cancelled');

      const error = await errorOf(
        service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { ...RESCHEDULE, revision: 2 }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
    });

    it('checks the transition before the reason', async () => {
      storedWith('cancelled');

      const error = await errorOf(
        service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, status: 'postponed' }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID' });
    });

    it('answers 400 GAME_REASON_REQUIRED for a status change without a reason, before any other read', async () => {
      const error = await errorOf(
        service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, status: 'cancelled' }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'GAME_REASON_REQUIRED', status: HttpStatus.BAD_REQUEST });
      expect(calls).toEqual(['league', 'tournament', 'findGame']);
    });

    it('answers 400 GAME_DATE_OUTSIDE_TOURNAMENT for a reschedule after the tournament, before locking the venue', async () => {
      storedWith('postponed');

      const error = await errorOf(
        service.changeStatus(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { ...RESCHEDULE, start: { date: '2027-08-01', time: '10:00' } },
          CONTEXT,
        ),
      );

      expect(error).toMatchObject({ code: 'GAME_DATE_OUTSIDE_TOURNAMENT' });
      expect(venues.lockActiveVenue).not.toHaveBeenCalled();
    });

    it('answers 409 GAME_VENUE_BUSY for a reschedule into a busy venue, and writes nothing', async () => {
      storedWith('postponed');
      repository.findVenueConflict.mockResolvedValue({ id: CLASHING_GAME_ID, tournamentId: OTHER_TOURNAMENT_ID });

      const error = await errorOf(service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, RESCHEDULE, CONTEXT));

      expect(error).toMatchObject({
        code: 'GAME_VENUE_BUSY',
        details: { gameId: CLASHING_GAME_ID, tournamentId: OTHER_TOURNAMENT_ID },
      });
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('maps a duplicate key of the venue index on a reschedule to 409 GAME_VENUE_BUSY', async () => {
      storedWith('postponed');
      repository.update.mockRejectedValue(new DuplicateKeyError(['leagueId', 'venueId', 'startsAt']));

      const error = await errorOf(service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, RESCHEDULE, CONTEXT));

      expect(error).toMatchObject({ code: 'GAME_VENUE_BUSY' });
    });

    it('answers 409 GAME_REVISION_CONFLICT when the conditional update finds a newer revision', async () => {
      repository.update.mockResolvedValue(null);

      const error = await errorOf(
        service.changeStatus(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, status: 'cancelled', reason: REASON },
          CONTEXT,
        ),
      );

      expect(error).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
      expect(auditLog.record).not.toHaveBeenCalled();
    });
  });

  describe('umpires', () => {
    const WINDOW = {
      after: new Date('2027-03-07T14:00:00.000Z'),
      before: new Date('2027-03-07T18:00:00.000Z'),
    };
    const BUSY: GameUmpireConflict = { id: CLASHING_GAME_ID, tournamentId: OTHER_TOURNAMENT_ID, umpireId: UMPIRE_A };

    function storedWithUmpires(umpireIds: readonly string[], overrides: Partial<GameRecord> = {}): void {
      repository.findById.mockImplementation(() =>
        track<GameRecord | null>('findGame', buildStoredGame({ umpireIds, ...overrides })),
      );
    }

    describe('create', () => {
      it('locks the umpires in id order after the venue, checks their clash last and returns their names', async () => {
        const result = await service.create(
          LEAGUE_ID,
          TOURNAMENT_ID,
          { ...INPUT, umpireIds: [UMPIRE_B, UMPIRE_A] },
          CONTEXT,
        );

        expect(calls).toEqual([
          'league',
          'tournament',
          'entries',
          'venue',
          `lockActiveUmpire:${UMPIRE_A}`,
          `lockActiveUmpire:${UMPIRE_B}`,
          'teamConflict',
          'venueConflict',
          'umpireConflict',
          'create',
          'audit',
        ]);
        expect(repository.findUmpireConflict).toHaveBeenCalledWith(
          LEAGUE_ID,
          [UMPIRE_B, UMPIRE_A],
          WINDOW,
          FAKE_SESSION,
          undefined,
        );
        expect(repository.create.mock.calls[0]?.[0]).toMatchObject({ umpireIds: [UMPIRE_B, UMPIRE_A] });
        expect(result.umpires).toEqual([
          { id: UMPIRE_B, name: 'Fake Umpire 82' },
          { id: UMPIRE_A, name: 'Fake Umpire 81' },
        ]);
      });

      it('neither locks nor looks for an umpire clash for a game without umpires', async () => {
        const result = await service.create(LEAGUE_ID, TOURNAMENT_ID, INPUT, CONTEXT);

        expect(umpires.lockActiveUmpire).not.toHaveBeenCalled();
        expect(repository.findUmpireConflict).not.toHaveBeenCalled();
        expect(result.umpires).toEqual([]);
      });

      it.each([
        ['five umpires', [UMPIRE_A, UMPIRE_B, UMPIRE_C, THIRD_ID, OTHER_VENUE_ID]],
        ['an umpire twice', [UMPIRE_A, UMPIRE_A]],
      ])('answers 400 GAME_UMPIRES_INVALID for %s, before any read', async (_case, umpireIds) => {
        const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, { ...INPUT, umpireIds }, CONTEXT));

        expect(error).toMatchObject({ code: 'GAME_UMPIRES_INVALID', status: HttpStatus.BAD_REQUEST });
        expect(calls).toEqual([]);
      });

      it('stores nothing when an umpire is inactive', async () => {
        umpires.lockActiveUmpire.mockRejectedValue(new AppError(BASEBALL_ERRORS.UMPIRE_INACTIVE, HttpStatus.CONFLICT));

        const error = await errorOf(
          service.create(LEAGUE_ID, TOURNAMENT_ID, { ...INPUT, umpireIds: [UMPIRE_A] }, CONTEXT),
        );

        expect(error).toMatchObject({ code: 'UMPIRE_INACTIVE' });
        expect(repository.findTeamConflict).not.toHaveBeenCalled();
        expect(repository.create).not.toHaveBeenCalled();
      });

      it('answers 409 GAME_UMPIRE_BUSY with the clashing game, its tournament and the umpire, and stores nothing', async () => {
        repository.findUmpireConflict.mockResolvedValue(BUSY);

        const error = await errorOf(
          service.create(LEAGUE_ID, TOURNAMENT_ID, { ...INPUT, umpireIds: [UMPIRE_A] }, CONTEXT),
        );

        expect(error).toMatchObject({
          code: 'GAME_UMPIRE_BUSY',
          status: HttpStatus.CONFLICT,
          details: { gameId: CLASHING_GAME_ID, tournamentId: OTHER_TOURNAMENT_ID, umpireId: UMPIRE_A },
        });
        expect(repository.create).not.toHaveBeenCalled();
      });
    });

    describe('update', () => {
      it('changes only the umpires without a reason: locks and checks only the new one, no history item', async () => {
        storedWithUmpires([UMPIRE_A]);

        const result = await service.update(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, umpireIds: [UMPIRE_B, UMPIRE_A] },
          CONTEXT,
        );

        expect(calls).toEqual([
          'league',
          'tournament',
          'findGame',
          'entries',
          `lockActiveUmpire:${UMPIRE_B}`,
          'umpireConflict',
          'update',
          'audit',
          'venues',
          'umpires',
        ]);
        expect(umpires.lockUmpire).not.toHaveBeenCalled();
        expect(repository.findUmpireConflict).toHaveBeenCalledWith(
          LEAGUE_ID,
          [UMPIRE_B],
          WINDOW,
          FAKE_SESSION,
          GAME_ID,
        );
        expect(repository.update).toHaveBeenCalledWith(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          3,
          expect.objectContaining({ umpireIds: [UMPIRE_A, UMPIRE_B] }),
          [],
          FAKE_SESSION,
        );
        expect(auditLog.record.mock.calls[0]?.[0]).toMatchObject({
          action: BASEBALL_AUDIT_ACTIONS.GAME_UPDATED,
          changedFields: ['umpires'],
        });
        expect(result.umpires.map(({ id }) => id)).toEqual([UMPIRE_A, UMPIRE_B]);
      });

      it('keeps an umpire deactivated after it was assigned: it is neither locked nor checked again', async () => {
        storedWithUmpires([UMPIRE_A]);
        umpires.findByIds.mockResolvedValue([buildUmpire(UMPIRE_A, { active: false }), buildUmpire(UMPIRE_B)]);

        const result = await service.update(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, umpireIds: [UMPIRE_A, UMPIRE_B] },
          CONTEXT,
        );

        expect(umpires.lockActiveUmpire).toHaveBeenCalledTimes(1);
        expect(umpires.lockActiveUmpire).toHaveBeenCalledWith(LEAGUE_ID, UMPIRE_B, FAKE_SESSION);
        expect(result.umpires.map(({ id }) => id)).toEqual([UMPIRE_A, UMPIRE_B]);
      });

      it('removes an umpire without locking or checking any umpire', async () => {
        storedWithUmpires([UMPIRE_A, UMPIRE_B]);

        await service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, umpireIds: [UMPIRE_B] }, CONTEXT);

        expect(umpires.lockActiveUmpire).not.toHaveBeenCalled();
        expect(umpires.lockUmpire).not.toHaveBeenCalled();
        expect(repository.findUmpireConflict).not.toHaveBeenCalled();
        expect(repository.update.mock.calls[0]?.[4]).toMatchObject({ umpireIds: [UMPIRE_B] });
      });

      it('returns the game as it is for the same umpires in another order, writing and auditing nothing', async () => {
        storedWithUmpires([UMPIRE_A, UMPIRE_B]);

        const result = await service.update(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, umpireIds: [UMPIRE_B, UMPIRE_A], reason: REASON },
          CONTEXT,
        );

        expect(repository.update).not.toHaveBeenCalled();
        expect(auditLog.record).not.toHaveBeenCalled();
        expect(result.umpires.map(({ id }) => id)).toEqual([UMPIRE_A, UMPIRE_B]);
      });

      it('locks every umpire of the game without the active check, and checks them all, when the start moves', async () => {
        storedWithUmpires([UMPIRE_B, UMPIRE_A]);

        await service.update(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, start: { date: '2027-03-07', time: '10:00' }, venueId: OTHER_VENUE_ID, reason: REASON },
          CONTEXT,
        );
        await service.update(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, start: { date: '2027-03-07', time: '12:00' }, reason: REASON },
          CONTEXT,
        );

        expect(umpires.lockUmpire.mock.calls.map(([, id]) => id)).toEqual([UMPIRE_A, UMPIRE_B]);
        expect(umpires.lockActiveUmpire).not.toHaveBeenCalled();
        expect(repository.findUmpireConflict).toHaveBeenCalledTimes(1);
        expect(repository.findUmpireConflict.mock.calls[0]?.[1]).toEqual([UMPIRE_B, UMPIRE_A]);
      });

      it('adds an umpire to a postponed game without looking for its clash', async () => {
        storedWithUmpires([], { status: 'postponed' });

        await service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, umpireIds: [UMPIRE_A] }, CONTEXT);

        expect(umpires.lockActiveUmpire).toHaveBeenCalledWith(LEAGUE_ID, UMPIRE_A, FAKE_SESSION);
        expect(repository.findUmpireConflict).not.toHaveBeenCalled();
        expect(repository.update).toHaveBeenCalled();
      });

      it('still needs a reason when the same edit changes the venue', async () => {
        storedWithUmpires([]);

        const error = await errorOf(
          service.update(
            LEAGUE_ID,
            TOURNAMENT_ID,
            GAME_ID,
            { revision: 3, venueId: OTHER_VENUE_ID, umpireIds: [UMPIRE_A] },
            CONTEXT,
          ),
        );

        expect(error).toMatchObject({ code: 'GAME_REASON_REQUIRED' });
        expect(umpires.lockActiveUmpire).not.toHaveBeenCalled();
      });

      it('lists the schedule fields, then umpires, and keeps history items only for the schedule', async () => {
        storedWithUmpires([]);

        await service.update(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, start: { date: '2027-03-07', time: '12:00' }, umpireIds: [UMPIRE_A], reason: REASON },
          CONTEXT,
        );

        expect(repository.update.mock.calls[0]?.[5]?.map(({ field }) => field)).toEqual(['startsAt']);
        expect(auditLog.record.mock.calls[0]?.[0]).toMatchObject({ changedFields: ['startsAt', 'umpires'] });
      });

      it('answers 409 GAME_UMPIRE_BUSY for a newly added umpire and writes nothing', async () => {
        storedWithUmpires([]);
        repository.findUmpireConflict.mockResolvedValue(BUSY);

        const error = await errorOf(
          service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, umpireIds: [UMPIRE_A] }, CONTEXT),
        );

        expect(error).toMatchObject({ code: 'GAME_UMPIRE_BUSY', details: BUSY_DETAILS });
        expect(repository.update).not.toHaveBeenCalled();
      });

      it('answers 400 GAME_UMPIRES_INVALID for an umpire twice, before any read', async () => {
        const error = await errorOf(
          service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, umpireIds: [UMPIRE_A, UMPIRE_A] }, CONTEXT),
        );

        expect(error).toMatchObject({ code: 'GAME_UMPIRES_INVALID', status: HttpStatus.BAD_REQUEST });
        expect(calls).toEqual([]);
      });
    });

    describe('changeStatus', () => {
      const RESCHEDULE: ChangeGameStatusInput = {
        revision: 3,
        status: 'scheduled',
        start: { date: '2027-03-07', time: '10:00' },
        reason: REASON,
      };

      it('locks every umpire of a rescheduled game without the active check and checks their clash', async () => {
        storedWithUmpires([UMPIRE_B, UMPIRE_A], { status: 'postponed' });

        await service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, RESCHEDULE, CONTEXT);

        expect(umpires.lockUmpire.mock.calls.map(([, id]) => id)).toEqual([UMPIRE_A, UMPIRE_B]);
        expect(umpires.lockActiveUmpire).not.toHaveBeenCalled();
        expect(repository.findUmpireConflict).toHaveBeenCalledWith(
          LEAGUE_ID,
          [UMPIRE_B, UMPIRE_A],
          WINDOW,
          FAKE_SESSION,
          GAME_ID,
        );
      });

      it('answers 409 GAME_UMPIRE_BUSY for a reschedule into a slot where an umpire is busy', async () => {
        storedWithUmpires([UMPIRE_A], { status: 'postponed' });
        repository.findUmpireConflict.mockResolvedValue(BUSY);

        const error = await errorOf(service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, RESCHEDULE, CONTEXT));

        expect(error).toMatchObject({ code: 'GAME_UMPIRE_BUSY', details: BUSY_DETAILS });
        expect(repository.update).not.toHaveBeenCalled();
      });

      it('neither locks nor checks the umpires when postponing', async () => {
        storedWithUmpires([UMPIRE_A]);

        await service.changeStatus(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, status: 'postponed', reason: REASON },
          CONTEXT,
        );

        expect(umpires.lockUmpire).not.toHaveBeenCalled();
        expect(repository.findUmpireConflict).not.toHaveBeenCalled();
      });
    });

    describe('reads', () => {
      it('returns the umpire names in the stored order', async () => {
        storedWithUmpires([UMPIRE_B, UMPIRE_A]);

        const game = await service.findById(LEAGUE_ID, TOURNAMENT_ID, GAME_ID);

        expect(umpires.findByIds).toHaveBeenCalledWith(LEAGUE_ID, [UMPIRE_B, UMPIRE_A], undefined);
        expect(game.umpires).toEqual([
          { id: UMPIRE_B, name: 'Fake Umpire 82' },
          { id: UMPIRE_A, name: 'Fake Umpire 81' },
        ]);
      });

      it('fails as a broken invariant when a stored game points to a missing umpire', async () => {
        storedWithUmpires([UMPIRE_A]);
        umpires.findByIds.mockResolvedValue([]);

        const error = await errorOf(service.findById(LEAGUE_ID, TOURNAMENT_ID, GAME_ID));

        expect(error).not.toBeInstanceOf(AppError);
      });
    });
  });

  describe('scorer', () => {
    const SCORER_ID = '665f1c2e8a1b2c3d4e5f6a91';
    const OTHER_SCORER_ID = '665f1c2e8a1b2c3d4e5f6a92';

    function storedWithScorer(scorerId: string | undefined, overrides: Partial<GameRecord> = {}): void {
      repository.findById.mockImplementation(() =>
        track<GameRecord | null>(
          'findGame',
          buildStoredGame({ ...(scorerId === undefined ? {} : { scorerId }), ...overrides }),
        ),
      );
    }

    it('checks the scorer as an active scorer membership of the league, stores it and returns its account', async () => {
      const result = await service.create(LEAGUE_ID, TOURNAMENT_ID, { ...INPUT, scorerId: SCORER_ID }, CONTEXT);

      expect(organizations.hasActiveMembership).toHaveBeenCalledWith(LEAGUE_ID, SCORER_ID, 'scorer', FAKE_SESSION);
      expect(calls.indexOf('scorerCheck')).toBeLessThan(calls.indexOf('teamConflict'));
      expect(repository.create.mock.calls[0]?.[0]).toMatchObject({ scorerId: SCORER_ID });
      expect(result.scorer).toEqual({
        userId: SCORER_ID,
        email: 'fake.scorer@example.test',
        displayName: 'Fake Scorer Uno',
      });
    });

    it('neither checks nor reads a scorer for a game without one, or with null', async () => {
      const result = await service.create(LEAGUE_ID, TOURNAMENT_ID, { ...INPUT, scorerId: null }, CONTEXT);

      expect(organizations.hasActiveMembership).not.toHaveBeenCalled();
      expect(organizations.findAccounts).not.toHaveBeenCalled();
      expect(repository.create.mock.calls[0]?.[0]).not.toHaveProperty('scorerId');
      expect(result).not.toHaveProperty('scorer');
    });

    it('answers 409 GAME_SCORER_INVALID for an account that is not an active scorer of the league, storing nothing', async () => {
      organizations.hasActiveMembership.mockResolvedValue(false);

      const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, { ...INPUT, scorerId: SCORER_ID }, CONTEXT));

      expect(error).toMatchObject({ code: 'GAME_SCORER_INVALID', status: HttpStatus.CONFLICT });
      expect(repository.create).not.toHaveBeenCalled();
    });

    describe('game.created fields', () => {
      const BASE_FIELDS = ['tournamentId', 'homeEntryId', 'awayEntryId', 'venueId', 'startsAt', 'status'];

      it.each([
        ['neither umpires nor a scorer', {}, BASE_FIELDS],
        ['an empty umpire list and a null scorer', { umpireIds: [], scorerId: null }, BASE_FIELDS],
        ['umpires', { umpireIds: [UMPIRE_A] }, [...BASE_FIELDS, 'umpires']],
        ['a scorer', { scorerId: SCORER_ID }, [...BASE_FIELDS, 'scorerId']],
        [
          'umpires and a scorer',
          { umpireIds: [UMPIRE_A], scorerId: SCORER_ID },
          [...BASE_FIELDS, 'umpires', 'scorerId'],
        ],
      ])('lists the stored fields for a game with %s', async (_case, extra, expected) => {
        await service.create(LEAGUE_ID, TOURNAMENT_ID, { ...INPUT, ...extra }, CONTEXT);

        expect(auditLog.record.mock.calls[0]?.[0].changedFields).toEqual(expected);
      });

      it('never puts the umpire or scorer ids in the entry', async () => {
        await service.create(
          LEAGUE_ID,
          TOURNAMENT_ID,
          { ...INPUT, umpireIds: [UMPIRE_A], scorerId: SCORER_ID },
          CONTEXT,
        );

        const entry = JSON.stringify(auditLog.record.mock.calls[0]?.[0]);
        expect(entry).not.toContain(UMPIRE_A);
        expect(entry).not.toContain(SCORER_ID);
      });
    });

    it('sets a scorer without a reason: no history item, audited as scorerId', async () => {
      storedWithScorer(undefined);

      await service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, scorerId: SCORER_ID }, CONTEXT);

      expect(repository.update).toHaveBeenCalledWith(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        3,
        expect.objectContaining({ scorerId: SCORER_ID }),
        [],
        FAKE_SESSION,
      );
      expect(auditLog.record.mock.calls[0]?.[0]).toMatchObject({ changedFields: ['scorerId'] });
    });

    it('removes the scorer with null, without checking anything', async () => {
      storedWithScorer(SCORER_ID);

      await service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, scorerId: null }, CONTEXT);

      expect(organizations.hasActiveMembership).not.toHaveBeenCalled();
      expect(repository.update.mock.calls[0]?.[4]).toMatchObject({ scorerId: null });
    });

    it('keeps a stale scorer that is sent unchanged: nothing is checked, written or audited', async () => {
      storedWithScorer(SCORER_ID);
      organizations.hasActiveMembership.mockResolvedValue(false);

      const result = await service.update(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        { revision: 3, scorerId: SCORER_ID },
        CONTEXT,
      );

      expect(organizations.hasActiveMembership).not.toHaveBeenCalled();
      expect(repository.update).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
      expect(result.scorer?.userId).toBe(SCORER_ID);
    });

    it('keeps a stale scorer while another field changes, and checks only a new one', async () => {
      storedWithScorer(SCORER_ID);
      organizations.hasActiveMembership.mockResolvedValue(false);

      await service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, umpireIds: [UMPIRE_A] }, CONTEXT);
      const error = await errorOf(
        service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, scorerId: OTHER_SCORER_ID }, CONTEXT),
      );

      expect(repository.update.mock.calls[0]?.[4]).not.toHaveProperty('scorerId');
      expect(error).toMatchObject({ code: 'GAME_SCORER_INVALID' });
      expect(organizations.hasActiveMembership).toHaveBeenCalledTimes(1);
    });

    it('answers 409 GAME_CANCELLED for a scorer change of a cancelled game, before checking it', async () => {
      storedWithScorer(undefined, { status: 'cancelled' });

      const error = await errorOf(
        service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, scorerId: SCORER_ID }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'GAME_CANCELLED' });
      expect(organizations.hasActiveMembership).not.toHaveBeenCalled();
    });

    it('lists umpires, then scorerId, after the schedule fields', async () => {
      storedWithScorer(undefined);

      await service.update(
        LEAGUE_ID,
        TOURNAMENT_ID,
        GAME_ID,
        {
          revision: 3,
          start: { date: '2027-03-07', time: '12:00' },
          umpireIds: [UMPIRE_A],
          scorerId: SCORER_ID,
          reason: REASON,
        },
        CONTEXT,
      );

      expect(auditLog.record.mock.calls[0]?.[0]).toMatchObject({ changedFields: ['startsAt', 'umpires', 'scorerId'] });
    });

    it('fails as a broken invariant when the scorer account of a game is missing', async () => {
      storedWithScorer(SCORER_ID);
      organizations.findAccounts.mockResolvedValue([]);

      const error = await errorOf(service.findById(LEAGUE_ID, TOURNAMENT_ID, GAME_ID));

      expect(error).not.toBeInstanceOf(AppError);
    });
  });

  describe('result lock', () => {
    const RESULT_STATUSES = ['submitted', 'returned', 'published'] as const;
    const SCORER_ID = '665f1c2e8a1b2c3d4e5f6a91';
    const UMPIRE_ID = '665f1c2e8a1b2c3d4e5f6a81';

    function storedWith(status: GameStatus): void {
      repository.findById.mockImplementation(() => track<GameRecord | null>('findGame', buildStoredGame({ status })));
    }

    it.each([
      [
        'edit of the start',
        { revision: 3, start: { date: '2027-03-07', time: '12:00' }, reason: REASON },
        RESULT_STATUSES,
      ],
      ['change of the umpires', { revision: 3, umpireIds: [UMPIRE_ID] }, RESULT_STATUSES],
      ['change of the scorer', { revision: 3, scorerId: SCORER_ID }, ['submitted', 'published']],
      ['request that changes nothing', { revision: 3, venueId: VENUE_ID }, RESULT_STATUSES],
      ['removal of the scorer', { revision: 3, scorerId: null }, RESULT_STATUSES],
      [
        'scorer change with an unchanged venue',
        { revision: 3, scorerId: SCORER_ID, venueId: VENUE_ID },
        RESULT_STATUSES,
      ],
      [
        'scorer change with an unchanged umpire list',
        { revision: 3, scorerId: SCORER_ID, umpireIds: [] },
        RESULT_STATUSES,
      ],
      ['scorer change with a reason', { revision: 3, scorerId: SCORER_ID, reason: REASON }, RESULT_STATUSES],
    ] satisfies readonly (readonly [string, UpdateGameInput, readonly GameStatus[]])[])(
      'answers 409 GAME_RESULT_LOCKED for an %s of a game in each locked status, writing nothing',
      async (_name, input, statuses) => {
        for (const status of statuses) {
          storedWith(status);

          const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, input, CONTEXT));

          expect(error).toMatchObject({ code: 'GAME_RESULT_LOCKED', status: HttpStatus.CONFLICT });
        }
        expect(entries.findViews).not.toHaveBeenCalled();
        expect(umpires.lockActiveUmpire).not.toHaveBeenCalled();
        expect(organizations.hasActiveMembership).not.toHaveBeenCalled();
        expect(repository.update).not.toHaveBeenCalled();
      },
    );

    describe('scorer of a returned game', () => {
      const NEW_SCORER_ID = '665f1c2e8a1b2c3d4e5f6a92';

      function storedReturned(): void {
        repository.findById.mockImplementation(() =>
          track<GameRecord | null>('findGame', buildStoredGame({ status: 'returned', scorerId: SCORER_ID })),
        );
      }

      it('replaces it: checks the new scorer, writes it at the next revision without history, audits scorerId', async () => {
        storedReturned();

        const result = await service.update(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, scorerId: NEW_SCORER_ID },
          CONTEXT,
        );

        expect(organizations.hasActiveMembership).toHaveBeenCalledWith(
          LEAGUE_ID,
          NEW_SCORER_ID,
          'scorer',
          FAKE_SESSION,
        );
        expect(repository.update).toHaveBeenCalledWith(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          3,
          expect.objectContaining({ scorerId: NEW_SCORER_ID }),
          [],
          FAKE_SESSION,
        );
        expect(repository.update.mock.calls[0]?.[4]).not.toHaveProperty('status');
        expect(auditLog.record.mock.calls[0]?.[0]).toMatchObject({
          action: 'game.updated',
          changedFields: ['scorerId'],
        });
        expect(venues.lockActiveVenue).not.toHaveBeenCalled();
        expect(repository.findTeamConflict).not.toHaveBeenCalled();
        expect(repository.findVenueConflict).not.toHaveBeenCalled();
        expect(repository.findUmpireConflict).not.toHaveBeenCalled();
        expect(result).toMatchObject({ revision: 4, scorer: { userId: NEW_SCORER_ID } });
      });

      it('answers 409 GAME_SCORER_INVALID for an account that is not an active scorer, writing nothing', async () => {
        storedReturned();
        organizations.hasActiveMembership.mockResolvedValue(false);

        const error = await errorOf(
          service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, scorerId: NEW_SCORER_ID }, CONTEXT),
        );

        expect(error).toMatchObject({ code: 'GAME_SCORER_INVALID', status: HttpStatus.CONFLICT });
        expect(repository.update).not.toHaveBeenCalled();
      });

      it('returns the game as it is for its own scorer, writing nothing', async () => {
        storedReturned();

        const result = await service.update(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, scorerId: SCORER_ID },
          CONTEXT,
        );

        expect(repository.update).not.toHaveBeenCalled();
        expect(auditLog.record).not.toHaveBeenCalled();
        expect(result).toMatchObject({ status: 'returned', revision: 3 });
      });

      it('answers 409 GAME_REVISION_CONFLICT for a stale revision', async () => {
        storedReturned();

        const error = await errorOf(
          service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 2, scorerId: NEW_SCORER_ID }, CONTEXT),
        );

        expect(error).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
        expect(repository.update).not.toHaveBeenCalled();
      });
    });

    it.each(RESULT_STATUSES)('answers 409 GAME_RESULT_LOCKED for a status change of a %s game', async (status) => {
      storedWith(status);

      const error = await errorOf(
        service.changeStatus(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, status: 'cancelled', reason: REASON },
          CONTEXT,
        ),
      );

      expect(error).toMatchObject({ code: 'GAME_RESULT_LOCKED', status: HttpStatus.CONFLICT });
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('answers 409 GAME_REVISION_CONFLICT before GAME_RESULT_LOCKED for a stale revision', async () => {
      repository.findById.mockResolvedValue(buildStoredGame({ status: 'submitted', revision: 4 }));

      const error = await errorOf(
        service.update(LEAGUE_ID, TOURNAMENT_ID, GAME_ID, { revision: 3, venueId: VENUE_ID }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
    });

    it('answers 409 GAME_REVISION_CONFLICT before GAME_RESULT_LOCKED for a stale status change', async () => {
      repository.findById.mockResolvedValue(buildStoredGame({ status: 'published', revision: 4 }));

      const error = await errorOf(
        service.changeStatus(
          LEAGUE_ID,
          TOURNAMENT_ID,
          GAME_ID,
          { revision: 3, status: 'cancelled', reason: REASON },
          CONTEXT,
        ),
      );

      expect(error).toMatchObject({ code: 'GAME_REVISION_CONFLICT' });
      expect(repository.update).not.toHaveBeenCalled();
    });

    it.each(['scheduled', 'postponed'] as const)(
      'answers 409 GAME_STATUS_TRANSITION_INVALID for a result status as the target of a %s game',
      async (from) => {
        for (const to of RESULT_STATUSES) {
          storedWith(from);

          const error = await errorOf(
            service.changeStatus(
              LEAGUE_ID,
              TOURNAMENT_ID,
              GAME_ID,
              { revision: 3, status: to, reason: REASON },
              CONTEXT,
            ),
          );

          expect(error).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID', status: HttpStatus.CONFLICT });
        }
        expect(repository.update).not.toHaveBeenCalled();
      },
    );
  });

  describe('reads', () => {
    it('checks the tournament, then reads one page with its entries and venues', async () => {
      const game = buildGame({
        ...INPUT,
        leagueId: LEAGUE_ID,
        tournamentId: TOURNAMENT_ID,
        startsAt: CREATED_AT,
        umpireIds: [],
      });
      repository.findPage.mockResolvedValue({ items: [game], total: 1 });

      const page = await service.findPage(LEAGUE_ID, TOURNAMENT_ID, { status: 'scheduled' }, { page: 1, limit: 20 });

      expect(tournaments.findById).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID);
      expect(repository.findPage).toHaveBeenCalledWith(
        LEAGUE_ID,
        TOURNAMENT_ID,
        { status: 'scheduled' },
        { page: 1, limit: 20 },
      );
      expect(entries.findViews).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, [HOME_ID, AWAY_ID]);
      expect(venues.findByIds).toHaveBeenCalledWith(LEAGUE_ID, [VENUE_ID]);
      expect(page).toMatchObject({
        total: 1,
        page: 1,
        limit: 20,
        items: [{ id: GAME_ID, venue: { name: 'Fake Ballpark' } }],
      });
    });

    it('does not read entries or venues for an empty page', async () => {
      await service.findPage(LEAGUE_ID, TOURNAMENT_ID, {}, { page: 1, limit: 20 });

      expect(entries.findViews).not.toHaveBeenCalled();
      expect(venues.findByIds).not.toHaveBeenCalled();
    });

    it('answers 404 GAME_NOT_FOUND for a game that is not in the tournament', async () => {
      const error = await errorOf(service.findById(LEAGUE_ID, TOURNAMENT_ID, GAME_ID));

      expect(error).toMatchObject({ code: 'GAME_NOT_FOUND', status: HttpStatus.NOT_FOUND });
    });

    it('fails as a broken invariant when a stored game points to a missing venue', async () => {
      const game = buildGame({
        ...INPUT,
        leagueId: LEAGUE_ID,
        tournamentId: TOURNAMENT_ID,
        startsAt: CREATED_AT,
        umpireIds: [],
      });
      repository.findById.mockResolvedValue(game);
      venues.findByIds.mockResolvedValue([]);

      const error = await errorOf(service.findById(LEAGUE_ID, TOURNAMENT_ID, GAME_ID));

      expect(error).not.toBeInstanceOf(AppError);
    });
  });

  describe('markResultSubmitted', () => {
    const SESSION = Object.freeze({}) as unknown as ClientSession;

    it.each(['scheduled', 'returned'] as const)(
      'moves a %s game to submitted with a status history item and the next revision',
      async (status) => {
        const game = buildStoredGame({ status });

        const updated = await service.markResultSubmitted(game, ACTOR_ID, SESSION);

        expect(repository.update).toHaveBeenCalledWith(
          LEAGUE_ID,
          TOURNAMENT_ID,
          game.id,
          3,
          {
            startsAt: game.startsAt,
            venueId: VENUE_ID,
            homeEntryId: HOME_ID,
            awayEntryId: AWAY_ID,
            status: 'submitted',
          },
          [
            {
              field: 'status',
              from: status,
              to: 'submitted',
              at: CHANGED_AT,
              actorId: ACTOR_ID,
              reason: 'resultSubmitted',
            },
          ],
          SESSION,
        );
        expect(updated).toMatchObject({ status: 'submitted', revision: 4 });
        expect(auditLog.record).not.toHaveBeenCalled();
      },
    );

    it.each(['postponed', 'cancelled', 'submitted', 'published'] as const)(
      'refuses a %s game with 409 GAME_NOT_CAPTURABLE, writing nothing',
      async (status) => {
        const error = await service
          .markResultSubmitted(buildStoredGame({ status }), ACTOR_ID, SESSION)
          .catch((caught: unknown) => caught);

        expect(error).toMatchObject({ code: 'GAME_NOT_CAPTURABLE', status: 409 });
        expect(repository.update).not.toHaveBeenCalled();
      },
    );

    it('answers 409 GAME_REVISION_CONFLICT when the game changed in between', async () => {
      repository.update.mockImplementation(() => track<GameRecord | null>('update', null));

      const error = await service
        .markResultSubmitted(buildStoredGame(), ACTOR_ID, SESSION)
        .catch((caught: unknown) => caught);

      expect(error).toMatchObject({ code: 'GAME_REVISION_CONFLICT', status: 409 });
    });
  });

  describe('markResultReturned and markResultPublished', () => {
    const SESSION = Object.freeze({}) as unknown as ClientSession;
    const RESULT = {
      homeRuns: 5,
      awayRuns: 3,
      inningsPlayed: 7,
      type: 'regular' as const,
      winnerEntryId: HOME_ID,
      reportId: '665f1c2e8a1b2c3d4e5f6c01',
      version: 1,
      publishedAt: CHANGED_AT,
    };

    it('moves a submitted game to returned with the resultReturned history item', async () => {
      const game = buildStoredGame({ status: 'submitted' });

      await service.markResultReturned(game, ACTOR_ID, SESSION);

      expect(repository.update).toHaveBeenCalledWith(
        LEAGUE_ID,
        TOURNAMENT_ID,
        game.id,
        3,
        { startsAt: game.startsAt, venueId: VENUE_ID, homeEntryId: HOME_ID, awayEntryId: AWAY_ID, status: 'returned' },
        [
          {
            field: 'status',
            from: 'submitted',
            to: 'returned',
            at: CHANGED_AT,
            actorId: ACTOR_ID,
            reason: 'resultReturned',
          },
        ],
        SESSION,
      );
    });

    it('moves a submitted game to published with its result and the resultPublished history item', async () => {
      const game = buildStoredGame({ status: 'submitted' });

      await service.markResultPublished(game, RESULT, ACTOR_ID, SESSION);

      expect(repository.update).toHaveBeenCalledWith(
        LEAGUE_ID,
        TOURNAMENT_ID,
        game.id,
        3,
        expect.objectContaining({ status: 'published', result: RESULT }),
        [expect.objectContaining({ from: 'submitted', to: 'published', reason: 'resultPublished' })],
        SESSION,
      );
    });

    it.each(['scheduled', 'returned', 'published'] as const)(
      'refuses to return or publish a %s game with 409 GAME_STATUS_TRANSITION_INVALID',
      async (status) => {
        const game = buildStoredGame({ status });

        const returned = await service.markResultReturned(game, ACTOR_ID, SESSION).catch((caught: unknown) => caught);
        const published = await service
          .markResultPublished(game, RESULT, ACTOR_ID, SESSION)
          .catch((caught: unknown) => caught);

        expect(returned).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID', status: 409 });
        expect(published).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID', status: 409 });
        expect(repository.update).not.toHaveBeenCalled();
      },
    );
  });

  describe('markResultCorrected', () => {
    const SESSION = Object.freeze({}) as unknown as ClientSession;
    const PUBLISHED = {
      homeRuns: 5,
      awayRuns: 3,
      inningsPlayed: 7,
      type: 'regular' as const,
      winnerEntryId: HOME_ID,
      reportId: '665f1c2e8a1b2c3d4e5f6c01',
      version: 1,
      publishedAt: CHANGED_AT,
    };
    const CORRECTED = { ...PUBLISHED, homeRuns: 6, reportId: '665f1c2e8a1b2c3d4e5f6c02', version: 2 };

    it('replaces the result of a published game with a result history item from 5-3 to 6-3', async () => {
      const game = buildStoredGame({ status: 'published', result: PUBLISHED });

      await service.markResultCorrected(game, CORRECTED, ACTOR_ID, SESSION);

      expect(repository.update).toHaveBeenCalledWith(
        LEAGUE_ID,
        TOURNAMENT_ID,
        game.id,
        3,
        {
          startsAt: game.startsAt,
          venueId: VENUE_ID,
          homeEntryId: HOME_ID,
          awayEntryId: AWAY_ID,
          status: 'published',
          result: CORRECTED,
        },
        [
          {
            field: 'result',
            from: '5-3',
            to: '6-3',
            at: CHANGED_AT,
            actorId: ACTOR_ID,
            reason: 'resultCorrected',
          },
        ],
        SESSION,
      );
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it.each(['scheduled', 'submitted', 'returned', 'cancelled'] as const)(
      'refuses a %s game with 409 GAME_STATUS_TRANSITION_INVALID, writing nothing',
      async (status) => {
        const error = await service
          .markResultCorrected(buildStoredGame({ status }), CORRECTED, ACTOR_ID, SESSION)
          .catch((caught: unknown) => caught);

        expect(error).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID', status: 409 });
        expect(repository.update).not.toHaveBeenCalled();
      },
    );

    it('refuses a published game without a stored result, a broken invariant', async () => {
      const error = await service
        .markResultCorrected(buildStoredGame({ status: 'published' }), CORRECTED, ACTOR_ID, SESSION)
        .catch((caught: unknown) => caught);

      expect(error).toMatchObject({ code: 'GAME_STATUS_TRANSITION_INVALID', status: 409 });
    });

    it('answers 409 GAME_REVISION_CONFLICT when the game changed in between', async () => {
      repository.update.mockImplementation(() => track<GameRecord | null>('update', null));

      const error = await service
        .markResultCorrected(buildStoredGame({ status: 'published', result: PUBLISHED }), CORRECTED, ACTOR_ID, SESSION)
        .catch((caught: unknown) => caught);

      expect(error).toMatchObject({ code: 'GAME_REVISION_CONFLICT', status: 409 });
    });
  });
});
