import { DEFAULT_TOURNAMENT_SETTINGS, TOURNAMENT_STATUSES } from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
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
import { BASEBALL_AUDIT_ACTIONS } from '../../../../src/modules/league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../../../../src/modules/league/baseball-errors';
import { LeagueContextService } from '../../../../src/modules/league/league-context.service';
import { TeamEntriesRepository } from '../../../../src/modules/team-entries/team-entries.repository';
import { TeamEntriesService } from '../../../../src/modules/team-entries/team-entries.service';
import type { CreateTeamEntryData, TeamEntryRecord } from '../../../../src/modules/team-entries/team-entries.types';
import { TeamsService } from '../../../../src/modules/teams/teams.service';
import type { TeamRecord } from '../../../../src/modules/teams/teams.types';
import { TournamentsService } from '../../../../src/modules/tournaments/tournaments.service';
import type { TournamentRecord } from '../../../../src/modules/tournaments/tournaments.types';
import { FakeClock } from '../../../helpers/fake-clock';

const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a71';
const TOURNAMENT_ID = '665f1c2e8a1b2c3d4e5f6a72';
const TEAM_ID = '665f1c2e8a1b2c3d4e5f6a73';
const OTHER_TEAM_ID = '665f1c2e8a1b2c3d4e5f6a74';
const ENTRY_ID = '665f1c2e8a1b2c3d4e5f6a75';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID }, requestId: 'fake-request-1' };

type RepositoryPort = Pick<TeamEntriesRepository, 'create' | 'findById' | 'findPage'>;

function buildTournament(overrides: Partial<TournamentRecord> = {}): TournamentRecord {
  return {
    id: TOURNAMENT_ID,
    leagueId: LEAGUE_ID,
    seasonId: '665f1c2e8a1b2c3d4e5f6a76',
    categoryId: '665f1c2e8a1b2c3d4e5f6a77',
    name: 'Fake Tournament',
    slug: 'fake-tournament',
    sport: 'baseball',
    status: TOURNAMENT_STATUSES.ACTIVE,
    startsOn: '2026-03-01',
    endsOn: '2026-07-31',
    settings: DEFAULT_TOURNAMENT_SETTINGS,
    changeHistory: [],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function buildTeam(overrides: Partial<TeamRecord> = {}): TeamRecord {
  return {
    id: TEAM_ID,
    leagueId: LEAGUE_ID,
    name: 'Fake Lions',
    slug: 'fake-lions',
    colors: { primary: '#aabbcc', secondary: '#112233' },
    active: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function buildEntry(overrides: Partial<TeamEntryRecord> = {}): TeamEntryRecord {
  return {
    id: ENTRY_ID,
    leagueId: LEAGUE_ID,
    tournamentId: TOURNAMENT_ID,
    teamId: TEAM_ID,
    joinedOn: '2026-01-15',
    status: 'active',
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function fakeRepository(): jest.Mocked<RepositoryPort> {
  return {
    create: jest.fn((data: CreateTeamEntryData, _session?: ClientSession) => Promise.resolve(buildEntry({ ...data }))),
    findById: jest.fn((_leagueId: string, _tournamentId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<TeamEntryRecord | null>(buildEntry()),
    ),
    findPage: jest.fn((_leagueId: string, _tournamentId: string, _request: PageRequest) =>
      Promise.resolve<Page<TeamEntryRecord>>({ items: [], total: 0 }),
    ),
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

describe('TeamEntriesService', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let leagueContext: jest.Mocked<Pick<LeagueContextService, 'assertLeagueExists'>>;
  let tournaments: jest.Mocked<Pick<TournamentsService, 'lockOpenTournament' | 'findById'>>;
  let teams: jest.Mocked<Pick<TeamsService, 'lockActiveTeam' | 'findByIds'>>;
  let auditLog: jest.Mocked<Pick<AuditLogService, 'record'>>;
  let clock: FakeClock;
  let service: TeamEntriesService;

  beforeEach(async () => {
    repository = fakeRepository();
    clock = new FakeClock();
    leagueContext = { assertLeagueExists: jest.fn(() => Promise.resolve()) };
    tournaments = {
      lockOpenTournament: jest.fn((_leagueId: string, _id: string, _session: ClientSession) =>
        Promise.resolve(buildTournament()),
      ),
      findById: jest.fn((_leagueId: string, _id: string) => Promise.resolve(buildTournament())),
    };
    teams = {
      lockActiveTeam: jest.fn((_leagueId: string, _id: string, _session: ClientSession) =>
        Promise.resolve(buildTeam()),
      ),
      findByIds: jest.fn((_leagueId: string, _ids: readonly string[]) => Promise.resolve([buildTeam()])),
    };
    auditLog = {
      record: jest.fn((entry: AuditLogEntry) =>
        Promise.resolve({ ...entry, id: ENTRY_ID, at: CREATED_AT } as AuditLogRecord),
      ),
    };
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamEntriesService,
        { provide: TeamEntriesRepository, useValue: repository },
        { provide: LeagueContextService, useValue: leagueContext },
        { provide: TournamentsService, useValue: tournaments },
        { provide: TeamsService, useValue: teams },
        { provide: AuditLogService, useValue: auditLog },
        { provide: TransactionRunner, useValue: transactions },
        { provide: Clock, useValue: clock },
      ],
    }).compile();
    service = moduleRef.get(TeamEntriesService);
  });

  describe('create', () => {
    it('locks the tournament and the team in the transaction, stores the entry and records teamEntry.created', async () => {
      const result = await service.create(LEAGUE_ID, TOURNAMENT_ID, { teamId: TEAM_ID }, CONTEXT);

      expect(leagueContext.assertLeagueExists).toHaveBeenCalledWith(LEAGUE_ID, FAKE_SESSION);
      expect(tournaments.lockOpenTournament).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);
      expect(teams.lockActiveTeam).toHaveBeenCalledWith(LEAGUE_ID, TEAM_ID, FAKE_SESSION);
      expect(repository.create).toHaveBeenCalledWith(
        { leagueId: LEAGUE_ID, tournamentId: TOURNAMENT_ID, teamId: TEAM_ID, joinedOn: '2026-01-15' },
        FAKE_SESSION,
      );
      expect(result.team).toEqual({
        id: TEAM_ID,
        name: 'Fake Lions',
        slug: 'fake-lions',
        colors: { primary: '#aabbcc', secondary: '#112233' },
      });
      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.TEAM_ENTRY_CREATED,
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'teamEntry',
          entityId: ENTRY_ID,
          changedFields: ['tournamentId', 'teamId', 'joinedOn', 'status'],
        },
        FAKE_SESSION,
      );
    });

    it("sets joinedOn to the league's today, not the UTC date", async () => {
      // 02:00 UTC on March 2 is still March 1 in Mérida (UTC-6).
      clock.set(new Date('2026-03-02T02:00:00.000Z'));

      await service.create(LEAGUE_ID, TOURNAMENT_ID, { teamId: TEAM_ID }, CONTEXT);

      expect(repository.create).toHaveBeenCalledWith(expect.objectContaining({ joinedOn: '2026-03-01' }), FAKE_SESSION);
    });

    it('stores the ids of the locked documents, not the spelling of the body', async () => {
      await service.create(LEAGUE_ID, TOURNAMENT_ID, { teamId: TEAM_ID.toUpperCase() }, CONTEXT);

      expect(repository.create).toHaveBeenCalledWith(expect.objectContaining({ teamId: TEAM_ID }), FAKE_SESSION);
    });

    it('answers 404 ORGANIZATION_NOT_FOUND and writes nothing when the league is missing', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, { teamId: TEAM_ID }, CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
      expect(repository.create).not.toHaveBeenCalled();
    });

    it.each([
      ['a closed tournament', 'tournament', BASEBALL_ERRORS.TOURNAMENT_CLOSED, HttpStatus.CONFLICT],
      ['a missing tournament', 'tournament', BASEBALL_ERRORS.TOURNAMENT_NOT_FOUND, HttpStatus.NOT_FOUND],
      ['an inactive team', 'team', BASEBALL_ERRORS.TEAM_INACTIVE, HttpStatus.CONFLICT],
      ['a missing team', 'team', BASEBALL_ERRORS.TEAM_NOT_FOUND, HttpStatus.NOT_FOUND],
    ] as const)('passes on the error of %s and writes nothing', async (_case, lock, code, status) => {
      const rejection = new AppError(code, status);
      if (lock === 'tournament') tournaments.lockOpenTournament.mockRejectedValue(rejection);
      else teams.lockActiveTeam.mockRejectedValue(rejection);

      const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, { teamId: TEAM_ID }, CONTEXT));

      expect(error).toMatchObject({ code, status });
      expect(repository.create).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('turns a duplicate key into 409 TEAM_ENTRY_EXISTS', async () => {
      repository.create.mockRejectedValue(new DuplicateKeyError(['leagueId', 'tournamentId', 'teamId']));

      const error = await errorOf(service.create(LEAGUE_ID, TOURNAMENT_ID, { teamId: TEAM_ID }, CONTEXT));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'TEAM_ENTRY_EXISTS', status: 409 });
      expect(auditLog.record).not.toHaveBeenCalled();
    });
  });

  describe('findPage', () => {
    it('checks the tournament, then reads the page and its teams in one query', async () => {
      repository.findPage.mockResolvedValue({
        items: [buildEntry(), buildEntry({ id: '665f1c2e8a1b2c3d4e5f6a78', teamId: OTHER_TEAM_ID })],
        total: 2,
      });
      teams.findByIds.mockResolvedValue([buildTeam({ id: OTHER_TEAM_ID, name: 'Fake Bears' }), buildTeam()]);

      const page = await service.findPage(LEAGUE_ID, TOURNAMENT_ID, { page: 1, limit: 20 });

      expect(tournaments.findById).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID);
      expect(teams.findByIds).toHaveBeenCalledTimes(1);
      expect(teams.findByIds).toHaveBeenCalledWith(LEAGUE_ID, [TEAM_ID, OTHER_TEAM_ID]);
      expect(page).toMatchObject({ total: 2, page: 1, limit: 20 });
      expect(page.items.map(({ team }) => team.name)).toEqual(['Fake Lions', 'Fake Bears']);
    });

    it('answers the 404 of the tournament before reading entries', async () => {
      tournaments.findById.mockRejectedValue(new AppError(BASEBALL_ERRORS.TOURNAMENT_NOT_FOUND, HttpStatus.NOT_FOUND));

      const error = await errorOf(service.findPage(LEAGUE_ID, TOURNAMENT_ID, { page: 1, limit: 20 }));

      expect(error).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
      expect(repository.findPage).not.toHaveBeenCalled();
    });

    it('fails as an internal error when an entry points to a missing team', async () => {
      repository.findPage.mockResolvedValue({ items: [buildEntry()], total: 1 });
      teams.findByIds.mockResolvedValue([]);

      const error = await errorOf(service.findPage(LEAGUE_ID, TOURNAMENT_ID, { page: 1, limit: 20 }));

      expect(error).not.toBeInstanceOf(AppError);
    });
  });

  describe('findById', () => {
    it('returns the entry of the tournament with its team', async () => {
      const found = await service.findById(LEAGUE_ID, TOURNAMENT_ID, ENTRY_ID);

      expect(repository.findById).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, ENTRY_ID);
      expect(found).toMatchObject({ id: ENTRY_ID, team: { id: TEAM_ID, name: 'Fake Lions' } });
    });

    it('answers 404 TEAM_ENTRY_NOT_FOUND when the entry is missing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.findById(LEAGUE_ID, TOURNAMENT_ID, ENTRY_ID));

      expect(error).toMatchObject({ code: 'TEAM_ENTRY_NOT_FOUND', status: 404 });
    });
  });
});
