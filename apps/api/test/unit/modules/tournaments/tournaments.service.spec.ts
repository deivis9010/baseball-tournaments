import {
  DEFAULT_TOURNAMENT_SETTINGS,
  TOURNAMENT_STATUSES,
  type TournamentStatus,
} from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import type { Page, PageRequest } from '../../../../src/common/database/page';
import { AppError } from '../../../../src/common/errors/app-error';
import type { AuditContext } from '../../../../src/core/audit-log/audit-actor';
import { Clock } from '../../../../src/common/time/clock';
import { AuditLogService } from '../../../../src/core/audit-log/audit-log.service';
import type { AuditLogEntry, AuditLogRecord } from '../../../../src/core/audit-log/audit-log.types';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import type { CategoryRecord } from '../../../../src/modules/categories/categories.types';
import { CategoriesService } from '../../../../src/modules/categories/categories.service';
import { BASEBALL_AUDIT_ACTIONS } from '../../../../src/modules/league/baseball-audit-actions';
import { BASEBALL_ERRORS } from '../../../../src/modules/league/baseball-errors';
import { LeagueContextService } from '../../../../src/modules/league/league-context.service';
import { SeasonsService } from '../../../../src/modules/seasons/seasons.service';
import type { SeasonRecord } from '../../../../src/modules/seasons/seasons.types';
import {
  TOURNAMENT_TEAM_USAGE,
  type TournamentTeamUsage,
} from '../../../../src/modules/tournaments/tournament-team-usage';
import { TournamentsRepository } from '../../../../src/modules/tournaments/tournaments.repository';
import { TournamentsService } from '../../../../src/modules/tournaments/tournaments.service';
import type {
  CreateTournamentData,
  SettingsChangeRecord,
  TournamentListFilter,
  TournamentRecord,
  UpdateTournamentInput,
} from '../../../../src/modules/tournaments/tournaments.types';
import { buildTournamentInput } from '../../../builders/tournament.builder';
import { FakeClock } from '../../../helpers/fake-clock';

const TOURNAMENT_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a71';
const SEASON_ID = '665f1c2e8a1b2c3d4e5f6a72';
const CATEGORY_ID = '665f1c2e8a1b2c3d4e5f6a73';
const OTHER_CATEGORY_ID = '665f1c2e8a1b2c3d4e5f6a74';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID }, requestId: 'fake-request-1' };
const REFERENCES = { seasonId: SEASON_ID, categoryId: CATEGORY_ID };
const STATUSES = Object.values(TOURNAMENT_STATUSES);

type RepositoryPort = Pick<
  TournamentsRepository,
  'create' | 'findById' | 'findPage' | 'update' | 'setStatus' | 'applySettingsChanges' | 'delete' | 'bumpRevision'
>;

function buildRecord(overrides: Partial<TournamentRecord> = {}): TournamentRecord {
  return {
    id: TOURNAMENT_ID,
    leagueId: LEAGUE_ID,
    seasonId: SEASON_ID,
    categoryId: CATEGORY_ID,
    name: 'Fake Tournament',
    slug: 'fake-tournament',
    sport: 'baseball',
    status: TOURNAMENT_STATUSES.DRAFT,
    startsOn: '2026-03-01',
    endsOn: '2026-07-31',
    settings: DEFAULT_TOURNAMENT_SETTINGS,
    changeHistory: [],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function buildSeason(overrides: Partial<SeasonRecord> = {}): SeasonRecord {
  return {
    id: SEASON_ID,
    leagueId: LEAGUE_ID,
    year: 2026,
    status: 'active',
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function buildCategory(overrides: Partial<CategoryRecord> = {}): CategoryRecord {
  return {
    id: CATEGORY_ID,
    leagueId: LEAGUE_ID,
    name: 'Fake Aluminum',
    active: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function fakeRepository(): jest.Mocked<RepositoryPort> {
  return {
    create: jest.fn((data: CreateTournamentData, _session?: ClientSession) =>
      Promise.resolve(buildRecord({ ...data })),
    ),
    findById: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<TournamentRecord | null>(buildRecord()),
    ),
    findPage: jest.fn((_leagueId: string, _filter: TournamentListFilter, _request: PageRequest) =>
      Promise.resolve<Page<TournamentRecord>>({ items: [], total: 0 }),
    ),
    update: jest.fn((_leagueId: string, _id: string, patch: UpdateTournamentInput, _session?: ClientSession) =>
      Promise.resolve<TournamentRecord | null>(buildRecord({ ...patch })),
    ),
    setStatus: jest.fn((_leagueId: string, _id: string, status: TournamentStatus, _session?: ClientSession) =>
      Promise.resolve<TournamentRecord | null>(buildRecord({ status })),
    ),
    applySettingsChanges: jest.fn(
      (_leagueId: string, _id: string, changes: readonly SettingsChangeRecord[], _session?: ClientSession) =>
        Promise.resolve<TournamentRecord | null>(buildRecord({ changeHistory: changes })),
    ),
    delete: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) => Promise.resolve(true)),
    bumpRevision: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<TournamentRecord | null>(buildRecord()),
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

describe('TournamentsService', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let leagueContext: jest.Mocked<Pick<LeagueContextService, 'assertLeagueExists'>>;
  let seasons: jest.Mocked<Pick<SeasonsService, 'lockOpenSeason' | 'findById'>>;
  let categories: jest.Mocked<Pick<CategoriesService, 'lockActiveCategory'>>;
  let auditLog: jest.Mocked<Pick<AuditLogService, 'record'>>;
  let service: TournamentsService;
  let clock: FakeClock;
  let hasTeams: jest.Mock<TournamentTeamUsage['hasTeams']>;

  /** The entries recorded so far, without the session argument. */
  function recorded(): AuditLogEntry[] {
    return auditLog.record.mock.calls.map(([entry]) => entry);
  }

  beforeEach(async () => {
    repository = fakeRepository();
    clock = new FakeClock();
    hasTeams = jest.fn<TournamentTeamUsage['hasTeams']>(() => Promise.resolve(false));
    const teamUsage: TournamentTeamUsage = { hasTeams };
    leagueContext = { assertLeagueExists: jest.fn(() => Promise.resolve()) };
    seasons = {
      lockOpenSeason: jest.fn((_leagueId: string, _id: string, _session: ClientSession) =>
        Promise.resolve(buildSeason()),
      ),
      findById: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) => Promise.resolve(buildSeason())),
    };
    categories = {
      lockActiveCategory: jest.fn((_leagueId: string, id: string, _session: ClientSession) =>
        Promise.resolve(buildCategory({ id })),
      ),
    };
    auditLog = {
      record: jest.fn((entry: AuditLogEntry) =>
        Promise.resolve({ ...entry, id: TOURNAMENT_ID, at: CREATED_AT } as AuditLogRecord),
      ),
    };
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        TournamentsService,
        { provide: TournamentsRepository, useValue: repository },
        { provide: LeagueContextService, useValue: leagueContext },
        { provide: SeasonsService, useValue: seasons },
        { provide: CategoriesService, useValue: categories },
        { provide: AuditLogService, useValue: auditLog },
        { provide: TransactionRunner, useValue: transactions },
        { provide: Clock, useValue: clock },
        { provide: TOURNAMENT_TEAM_USAGE, useValue: teamUsage },
      ],
    }).compile();
    service = moduleRef.get(TournamentsService);
  });

  describe('create', () => {
    it('checks the league, locks the season and the category, creates a draft and records tournament.created', async () => {
      const input = buildTournamentInput(REFERENCES);

      const result = await service.create(LEAGUE_ID, input, CONTEXT);

      expect(leagueContext.assertLeagueExists).toHaveBeenCalledWith(LEAGUE_ID, FAKE_SESSION);
      expect(seasons.lockOpenSeason).toHaveBeenCalledWith(LEAGUE_ID, SEASON_ID, FAKE_SESSION);
      expect(categories.lockActiveCategory).toHaveBeenCalledWith(LEAGUE_ID, CATEGORY_ID, FAKE_SESSION);
      expect(repository.create).toHaveBeenCalledWith({ ...input, leagueId: LEAGUE_ID }, FAKE_SESSION);
      expect(result).toMatchObject({ name: input.name, status: 'draft' });
      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.TOURNAMENT_CREATED,
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'tournament',
          entityId: TOURNAMENT_ID,
          changedFields: [
            'seasonId',
            'categoryId',
            'name',
            'slug',
            'sport',
            'status',
            'startsOn',
            'endsOn',
            'settings',
          ],
        },
        FAKE_SESSION,
      );
    });

    it('answers 404 ORGANIZATION_NOT_FOUND and touches nothing when the league is missing', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.create(LEAGUE_ID, buildTournamentInput(REFERENCES), CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
      expect(seasons.lockOpenSeason).not.toHaveBeenCalled();
      expect(repository.create).not.toHaveBeenCalled();
    });

    it.each([
      [BASEBALL_ERRORS.SEASON_NOT_FOUND, HttpStatus.NOT_FOUND],
      [BASEBALL_ERRORS.SEASON_FINISHED, HttpStatus.CONFLICT],
    ] as const)('lets %s of the season lock through and creates nothing', async (code, status) => {
      seasons.lockOpenSeason.mockRejectedValue(new AppError(code, status));

      const error = await errorOf(service.create(LEAGUE_ID, buildTournamentInput(REFERENCES), CONTEXT));

      expect(error).toMatchObject({ code, status });
      expect(categories.lockActiveCategory).not.toHaveBeenCalled();
      expect(repository.create).not.toHaveBeenCalled();
    });

    it.each([
      [BASEBALL_ERRORS.CATEGORY_NOT_FOUND, HttpStatus.NOT_FOUND],
      [BASEBALL_ERRORS.CATEGORY_INACTIVE, HttpStatus.CONFLICT],
    ] as const)('lets %s of the category lock through and creates nothing', async (code, status) => {
      categories.lockActiveCategory.mockRejectedValue(new AppError(code, status));

      const error = await errorOf(service.create(LEAGUE_ID, buildTournamentInput(REFERENCES), CONTEXT));

      expect(error).toMatchObject({ code, status });
      expect(repository.create).not.toHaveBeenCalled();
    });

    it.each([
      ['2026-01-01', '2026-12-31', null],
      ['2026-12-01', '2027-01-31', null],
      ['2026-06-01', '2026-06-01', null],
      ['2026-12-31', '2027-12-31', null],
      ['2025-12-31', '2026-02-01', 'TOURNAMENT_START_OUTSIDE_SEASON_YEAR'],
      ['2027-01-01', '2027-02-01', 'TOURNAMENT_START_OUTSIDE_SEASON_YEAR'],
      ['2026-03-01', '2028-01-01', 'TOURNAMENT_END_TOO_LATE'],
      ['2026-03-01', '2026-02-28', 'TOURNAMENT_DATES_INVALID'],
      ['2026-02-30', '2026-03-31', 'TOURNAMENT_DATES_INVALID'],
      ['2026-03-01', '2026-13-01', 'TOURNAMENT_DATES_INVALID'],
    ])('in season 2026, %s → %s gives %p', async (startsOn, endsOn, code) => {
      const operation = service.create(LEAGUE_ID, buildTournamentInput(REFERENCES, { startsOn, endsOn }), CONTEXT);

      if (code === null) {
        await expect(operation).resolves.toMatchObject({ startsOn, endsOn });
      } else {
        expect(await errorOf(operation)).toMatchObject({ code, status: 400 });
        expect(repository.create).not.toHaveBeenCalled();
      }
    });

    it.each([
      [['leagueId', 'slug'], 'TOURNAMENT_SLUG_TAKEN'],
      [['leagueId', 'seasonId', 'name'], 'TOURNAMENT_NAME_TAKEN'],
    ])('turns a duplicate key on %j into 409 %s', async (fields, code) => {
      repository.create.mockRejectedValue(new DuplicateKeyError(fields));

      const error = await errorOf(service.create(LEAGUE_ID, buildTournamentInput(REFERENCES), CONTEXT));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code, status: 409 });
    });

    it('lets any other error propagate unchanged', async () => {
      const original = new Error('fake failure');
      repository.create.mockRejectedValue(original);

      expect(await errorOf(service.create(LEAGUE_ID, buildTournamentInput(REFERENCES), CONTEXT))).toBe(original);
    });
  });

  describe('reads', () => {
    it('returns a page with the filter passed to the repository', async () => {
      const records = [buildRecord()];
      repository.findPage.mockResolvedValue({ items: records, total: 3 });
      const filter = { seasonId: SEASON_ID, status: 'active' } as const;

      const result = await service.findPage(LEAGUE_ID, filter, { page: 2, limit: 1 });

      expect(repository.findPage).toHaveBeenCalledWith(LEAGUE_ID, filter, { page: 2, limit: 1 });
      expect(result).toEqual({ items: records, total: 3, page: 2, limit: 1 });
    });

    it('returns the tournament found by id', async () => {
      expect(await service.findById(LEAGUE_ID, TOURNAMENT_ID)).toEqual(buildRecord());
    });

    it('answers 404 TOURNAMENT_NOT_FOUND when findById finds nothing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.findById(LEAGUE_ID, TOURNAMENT_ID));

      expect(error).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND', status: 404 });
    });
  });

  describe('update', () => {
    it('writes only the changed fields and records tournament.updated with their names', async () => {
      const result = await service.update(
        LEAGUE_ID,
        TOURNAMENT_ID,
        { name: 'Fake Renamed', slug: 'fake-tournament', endsOn: '2026-08-31' },
        CONTEXT,
      );

      expect(repository.update).toHaveBeenCalledWith(
        LEAGUE_ID,
        TOURNAMENT_ID,
        { name: 'Fake Renamed', endsOn: '2026-08-31' },
        FAKE_SESSION,
      );
      expect(result).toMatchObject({ name: 'Fake Renamed', endsOn: '2026-08-31' });
      expect(recorded()).toEqual([
        expect.objectContaining({
          action: BASEBALL_AUDIT_ACTIONS.TOURNAMENT_UPDATED,
          entityId: TOURNAMENT_ID,
          changedFields: ['name', 'endsOn'],
        }),
      ]);
    });

    it('writes and records nothing, and checks nothing, when no field changes', async () => {
      const current = buildRecord();

      const result = await service.update(
        LEAGUE_ID,
        TOURNAMENT_ID,
        { name: current.name, categoryId: CATEGORY_ID.toUpperCase(), startsOn: current.startsOn },
        CONTEXT,
      );

      expect(result).toEqual(current);
      expect(categories.lockActiveCategory).not.toHaveBeenCalled();
      expect(seasons.findById).not.toHaveBeenCalled();
      expect(repository.update).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('locks a new category before writing it', async () => {
      await service.update(LEAGUE_ID, TOURNAMENT_ID, { categoryId: OTHER_CATEGORY_ID }, CONTEXT);

      expect(categories.lockActiveCategory).toHaveBeenCalledWith(LEAGUE_ID, OTHER_CATEGORY_ID, FAKE_SESSION);
      expect(seasons.findById).not.toHaveBeenCalled();
      expect(recorded()[0]?.changedFields).toEqual(['categoryId']);
    });

    it('answers 409 CATEGORY_INACTIVE for an inactive new category and writes nothing', async () => {
      categories.lockActiveCategory.mockRejectedValue(
        new AppError(BASEBALL_ERRORS.CATEGORY_INACTIVE, HttpStatus.CONFLICT),
      );

      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, { categoryId: OTHER_CATEGORY_ID }, CONTEXT));

      expect(error).toMatchObject({ code: 'CATEGORY_INACTIVE', status: 409 });
      expect(repository.update).not.toHaveBeenCalled();
    });

    it.each([
      [{ startsOn: '2026-08-01' }, 'TOURNAMENT_DATES_INVALID'],
      [{ endsOn: '2026-02-01' }, 'TOURNAMENT_DATES_INVALID'],
      [{ startsOn: '2025-12-01' }, 'TOURNAMENT_START_OUTSIDE_SEASON_YEAR'],
      [{ endsOn: '2028-01-01' }, 'TOURNAMENT_END_TOO_LATE'],
      [{ endsOn: '2026-02-30' }, 'TOURNAMENT_DATES_INVALID'],
    ])('checks %j with the stored other date against the season year: %s', async (input, code) => {
      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, input, CONTEXT));

      expect(seasons.findById).toHaveBeenCalledWith(LEAGUE_ID, SEASON_ID, FAKE_SESSION);
      expect(error).toMatchObject({ code, status: 400 });
      expect(repository.update).not.toHaveBeenCalled();
    });

    it('accepts a new end in January of the next year', async () => {
      const result = await service.update(LEAGUE_ID, TOURNAMENT_ID, { endsOn: '2027-01-15' }, CONTEXT);

      expect(result.endsOn).toBe('2027-01-15');
    });

    it('edits a tournament of a finished season', async () => {
      seasons.findById.mockResolvedValue(buildSeason({ status: 'finished' }));

      const result = await service.update(LEAGUE_ID, TOURNAMENT_ID, { startsOn: '2026-04-01' }, CONTEXT);

      expect(result.startsOn).toBe('2026-04-01');
      expect(seasons.lockOpenSeason).not.toHaveBeenCalled();
    });

    it('answers 404 TOURNAMENT_NOT_FOUND when the tournament is missing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND', status: 404 });
    });

    it('answers 404 TOURNAMENT_NOT_FOUND when the tournament disappears before the write', async () => {
      repository.update.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND', status: 404 });
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 409 TOURNAMENT_SLUG_TAKEN for a duplicate slug', async () => {
      repository.update.mockRejectedValue(new DuplicateKeyError(['leagueId', 'slug']));

      const error = await errorOf(service.update(LEAGUE_ID, TOURNAMENT_ID, { slug: 'fake-taken' }, CONTEXT));

      expect(error).toMatchObject({ code: 'TOURNAMENT_SLUG_TAKEN', status: 409 });
    });
  });

  describe('changeStatus', () => {
    const allowed: readonly (readonly [TournamentStatus, TournamentStatus])[] = [
      ['draft', 'active'],
      ['draft', 'cancelled'],
      ['active', 'finished'],
      ['active', 'cancelled'],
    ];
    const pairs = STATUSES.flatMap((from) => STATUSES.map((to) => [from, to] as const));

    it.each(pairs)('from %s to %s follows the transition table', async (from, to) => {
      repository.findById.mockResolvedValue(buildRecord({ status: from }));
      const isAllowed = allowed.some(([a, b]) => a === from && b === to);

      const operation = service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, to, CONTEXT);

      if (isAllowed) {
        await expect(operation).resolves.toMatchObject({ status: to });
        expect(recorded()).toEqual([
          expect.objectContaining({
            action: BASEBALL_AUDIT_ACTIONS.TOURNAMENT_STATUS_CHANGED,
            changedFields: ['status'],
          }),
        ]);
      } else {
        expect(await errorOf(operation)).toMatchObject({ code: 'TOURNAMENT_STATUS_TRANSITION_INVALID', status: 409 });
        expect(repository.setStatus).not.toHaveBeenCalled();
        expect(auditLog.record).not.toHaveBeenCalled();
      }
    });

    it('answers 404 TOURNAMENT_NOT_FOUND when the tournament is missing or disappears', async () => {
      repository.findById.mockResolvedValueOnce(null);
      const missing = await errorOf(service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, 'active', CONTEXT));
      repository.setStatus.mockResolvedValueOnce(null);

      const gone = await errorOf(service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, 'active', CONTEXT));

      expect(missing).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
      expect(gone).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
    });
  });

  describe('changeSettings', () => {
    const REASON = 'Fake reason: agreed by the board';

    it('applies the changes with one instant, the actor and the reason, and records names and a reason code only', async () => {
      const at = new Date('2026-04-01T18:00:00.000Z');
      clock.set(at);

      const result = await service.changeSettings(
        LEAGUE_ID,
        TOURNAMENT_ID,
        { changes: { minAppearances: 4, forfeitRuns: 7, forfeitCredit: true }, reason: REASON },
        CONTEXT,
      );

      expect(leagueContext.assertLeagueExists).toHaveBeenCalledWith(LEAGUE_ID, FAKE_SESSION);
      expect(repository.findById).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);
      const changes: SettingsChangeRecord[] = [
        { field: 'minAppearances', from: 5, to: 4, at, actorId: ACTOR_ID, reason: REASON },
        { field: 'forfeitRuns', from: 9, to: 7, at, actorId: ACTOR_ID, reason: REASON },
      ];
      // Compared as `unknown[]`: the matcher types of `toHaveBeenCalledWith` recurse too deep into `JsonValue`.
      const calls: unknown[][] = repository.applySettingsChanges.mock.calls;
      expect(calls).toEqual([[LEAGUE_ID, TOURNAMENT_ID, changes, FAKE_SESSION]]);
      expect(result.changeHistory).toEqual(changes);
      expect(recorded()).toEqual([
        {
          action: BASEBALL_AUDIT_ACTIONS.TOURNAMENT_SETTINGS_CHANGED,
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'tournament',
          entityId: TOURNAMENT_ID,
          changedFields: ['minAppearances', 'forfeitRuns'],
          reason: 'settingsChange',
        },
      ]);
    });

    it.each(['draft', 'active'] as const)('changes the settings of a %s tournament', async (status) => {
      repository.findById.mockResolvedValue(buildRecord({ status }));

      await service.changeSettings(LEAGUE_ID, TOURNAMENT_ID, { changes: { innings: 7 }, reason: REASON }, CONTEXT);

      expect(repository.applySettingsChanges).toHaveBeenCalledTimes(1);
    });

    it.each(['finished', 'cancelled'] as const)('answers 409 TOURNAMENT_CLOSED for a %s tournament', async (status) => {
      repository.findById.mockResolvedValue(buildRecord({ status }));

      const error = await errorOf(
        service.changeSettings(LEAGUE_ID, TOURNAMENT_ID, { changes: { innings: 7 }, reason: REASON }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'TOURNAMENT_CLOSED', status: HttpStatus.CONFLICT });
      expect(repository.applySettingsChanges).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 400 VALIDATION_FAILED with atLeastOneField when nothing really changes', async () => {
      const error = await errorOf(
        service.changeSettings(
          LEAGUE_ID,
          TOURNAMENT_ID,
          { changes: { minAppearances: 5, rosterDeadline: { time: '23:59', days: 2 } }, reason: REASON },
          CONTEXT,
        ),
      );

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({
        code: ERROR_CODES.VALIDATION_FAILED,
        status: HttpStatus.BAD_REQUEST,
        details: {
          fields: expect.arrayContaining([
            { field: 'changes.minAppearances', constraints: ['atLeastOneField'] },
          ]) as unknown,
        },
      });
      expect(repository.applySettingsChanges).not.toHaveBeenCalled();
    });

    it('answers 404 TOURNAMENT_NOT_FOUND when the tournament is missing or disappears', async () => {
      const input = { changes: { innings: 7 }, reason: REASON };
      repository.findById.mockResolvedValueOnce(null);
      const missing = await errorOf(service.changeSettings(LEAGUE_ID, TOURNAMENT_ID, input, CONTEXT));
      repository.applySettingsChanges.mockResolvedValueOnce(null);

      const gone = await errorOf(service.changeSettings(LEAGUE_ID, TOURNAMENT_ID, input, CONTEXT));

      expect(missing).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND', status: 404 });
      expect(gone).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND', status: 404 });
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('refuses a system actor: the history needs a person', async () => {
      const error = await errorOf(
        service.changeSettings(
          LEAGUE_ID,
          TOURNAMENT_ID,
          { changes: { innings: 7 }, reason: REASON },
          { actor: { type: 'system' } },
        ),
      );

      expect(error).toBeInstanceOf(Error);
      expect(repository.findById).not.toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    it('deletes a draft and records tournament.deleted without changed fields', async () => {
      await service.delete(LEAGUE_ID, TOURNAMENT_ID, CONTEXT);

      expect(repository.delete).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);
      expect(recorded()).toEqual([
        expect.objectContaining({ action: BASEBALL_AUDIT_ACTIONS.TOURNAMENT_DELETED, entityId: TOURNAMENT_ID }),
      ]);
      expect(recorded()[0]).not.toHaveProperty('changedFields');
    });

    it('checks the registered teams inside the transaction', async () => {
      await service.delete(LEAGUE_ID, TOURNAMENT_ID, CONTEXT);

      expect(hasTeams).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);
    });

    it('answers 409 TOURNAMENT_HAS_TEAMS for a draft with registered teams and deletes nothing', async () => {
      hasTeams.mockResolvedValue(true);

      const error = await errorOf(service.delete(LEAGUE_ID, TOURNAMENT_ID, CONTEXT));

      expect(error).toMatchObject({ code: 'TOURNAMENT_HAS_TEAMS', status: 409 });
      expect(repository.delete).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it.each(['active', 'finished', 'cancelled'] as const)(
      'answers 409 TOURNAMENT_NOT_DRAFT for a %s tournament',
      async (status) => {
        repository.findById.mockResolvedValue(buildRecord({ status }));

        const error = await errorOf(service.delete(LEAGUE_ID, TOURNAMENT_ID, CONTEXT));

        expect(error).toMatchObject({ code: 'TOURNAMENT_NOT_DRAFT', status: 409 });
        expect(repository.delete).not.toHaveBeenCalled();
      },
    );

    it('answers 404 TOURNAMENT_NOT_FOUND when the tournament is missing or the delete removes nothing', async () => {
      repository.findById.mockResolvedValueOnce(null);
      const missing = await errorOf(service.delete(LEAGUE_ID, TOURNAMENT_ID, CONTEXT));
      repository.delete.mockResolvedValueOnce(false);

      const gone = await errorOf(service.delete(LEAGUE_ID, TOURNAMENT_ID, CONTEXT));

      expect(missing).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
      expect(gone).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
      expect(auditLog.record).not.toHaveBeenCalled();
    });
  });

  describe('lockOpenTournament', () => {
    it.each(['draft', 'active'] as const)('locks a %s tournament with the session and returns it', async (status) => {
      repository.bumpRevision.mockResolvedValue(buildRecord({ status }));

      const locked = await service.lockOpenTournament(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);

      expect(repository.bumpRevision).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);
      expect(locked).toMatchObject({ id: TOURNAMENT_ID, status });
    });

    it.each(['finished', 'cancelled'] as const)('answers 409 TOURNAMENT_CLOSED for a %s tournament', async (status) => {
      repository.bumpRevision.mockResolvedValue(buildRecord({ status }));

      const error = await errorOf(service.lockOpenTournament(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'TOURNAMENT_CLOSED', status: 409 });
    });

    it('answers 404 TOURNAMENT_NOT_FOUND when the tournament is missing or of another league', async () => {
      repository.bumpRevision.mockResolvedValue(null);

      const error = await errorOf(service.lockOpenTournament(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND', status: 404 });
    });
  });

  describe('lockUncancelledTournament', () => {
    it.each(['draft', 'active', 'finished'] as const)(
      'locks a %s tournament with the session and returns it',
      async (status) => {
        repository.bumpRevision.mockResolvedValue(buildRecord({ status }));

        const locked = await service.lockUncancelledTournament(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);

        expect(repository.bumpRevision).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);
        expect(locked).toMatchObject({ id: TOURNAMENT_ID, status });
      },
    );

    it('answers 409 TOURNAMENT_CLOSED for a cancelled tournament', async () => {
      repository.bumpRevision.mockResolvedValue(buildRecord({ status: 'cancelled' }));

      const error = await errorOf(service.lockUncancelledTournament(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'TOURNAMENT_CLOSED', status: 409 });
    });

    it('answers 404 TOURNAMENT_NOT_FOUND when the tournament is missing or of another league', async () => {
      repository.bumpRevision.mockResolvedValue(null);

      const error = await errorOf(service.lockUncancelledTournament(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND', status: 404 });
    });
  });
});
