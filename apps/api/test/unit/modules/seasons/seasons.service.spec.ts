import { SEASON_STATUSES, type SeasonStatus } from '@baseball-tournaments/contracts/baseball';
import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import type { Page, PageRequest } from '../../../../src/common/database/page';
import { AppError } from '../../../../src/common/errors/app-error';
import type { AuditContext } from '../../../../src/core/audit-log/audit-actor';
import { AuditLogService } from '../../../../src/core/audit-log/audit-log.service';
import type { AuditLogEntry, AuditLogRecord } from '../../../../src/core/audit-log/audit-log.types';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { BASEBALL_AUDIT_ACTIONS } from '../../../../src/modules/league/baseball-audit-actions';
import { LeagueContextService } from '../../../../src/modules/league/league-context.service';
import { SEASON_USAGE, type SeasonUsage } from '../../../../src/modules/seasons/season-usage';
import { SeasonsRepository } from '../../../../src/modules/seasons/seasons.repository';
import { SeasonsService } from '../../../../src/modules/seasons/seasons.service';
import type {
  CreateSeasonData,
  SeasonListFilter,
  SeasonRecord,
  UpdateSeasonInput,
} from '../../../../src/modules/seasons/seasons.types';
import { buildSeasonInput, buildUnnamedSeasonInput } from '../../../builders/season.builder';

const SEASON_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a71';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID }, requestId: 'fake-request-1' };

type RepositoryPort = Pick<
  SeasonsRepository,
  'create' | 'findById' | 'findPage' | 'update' | 'setStatus' | 'bumpRevision' | 'delete'
>;

function buildRecord(overrides: Partial<SeasonRecord> = {}): SeasonRecord {
  return {
    id: SEASON_ID,
    leagueId: LEAGUE_ID,
    name: 'Fake Season',
    year: 2026,
    status: SEASON_STATUSES.PLANNED,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function fakeRepository(): jest.Mocked<RepositoryPort> {
  return {
    create: jest.fn((data: CreateSeasonData, _session?: ClientSession) =>
      Promise.resolve(buildRecord({ ...data, status: SEASON_STATUSES.PLANNED })),
    ),
    findById: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<SeasonRecord | null>(buildRecord()),
    ),
    findPage: jest.fn((_leagueId: string, _filter: SeasonListFilter, _request: PageRequest) =>
      Promise.resolve<Page<SeasonRecord>>({ items: [], total: 0 }),
    ),
    update: jest.fn((_leagueId: string, _id: string, patch: UpdateSeasonInput, _session?: ClientSession) => {
      const { name: _name, ...withoutName } = buildRecord();
      return Promise.resolve<SeasonRecord | null>(
        typeof patch.name === 'string' ? buildRecord({ name: patch.name }) : withoutName,
      );
    }),
    setStatus: jest.fn((_leagueId: string, _id: string, status: SeasonStatus, _session?: ClientSession) =>
      Promise.resolve<SeasonRecord | null>(buildRecord({ status })),
    ),
    bumpRevision: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<SeasonRecord | null>(buildRecord()),
    ),
    delete: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) => Promise.resolve(true)),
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

describe('SeasonsService', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let leagueContext: jest.Mocked<Pick<LeagueContextService, 'assertLeagueExists'>>;
  let auditLog: jest.Mocked<Pick<AuditLogService, 'record'>>;
  let hasTournaments: jest.Mock<SeasonUsage['hasTournaments']>;
  let service: SeasonsService;

  /** The entries recorded so far, without the session argument. */
  function recorded(): AuditLogEntry[] {
    return auditLog.record.mock.calls.map(([entry]) => entry);
  }

  beforeEach(async () => {
    repository = fakeRepository();
    leagueContext = { assertLeagueExists: jest.fn(() => Promise.resolve()) };
    auditLog = {
      record: jest.fn((entry: AuditLogEntry) =>
        Promise.resolve({ ...entry, id: SEASON_ID, at: CREATED_AT } as AuditLogRecord),
      ),
    };
    hasTournaments = jest.fn<SeasonUsage['hasTournaments']>(() => Promise.resolve(false));
    const usage: SeasonUsage = { hasTournaments };
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        SeasonsService,
        { provide: SeasonsRepository, useValue: repository },
        { provide: LeagueContextService, useValue: leagueContext },
        { provide: AuditLogService, useValue: auditLog },
        { provide: TransactionRunner, useValue: transactions },
        { provide: SEASON_USAGE, useValue: usage },
      ],
    }).compile();
    service = moduleRef.get(SeasonsService);
  });

  describe('create', () => {
    it('checks the league inside the transaction, creates a planned season and records season.created', async () => {
      const input = buildSeasonInput();

      const result = await service.create(LEAGUE_ID, input, CONTEXT);

      expect(leagueContext.assertLeagueExists).toHaveBeenCalledWith(LEAGUE_ID, FAKE_SESSION);
      expect(repository.create).toHaveBeenCalledWith({ ...input, leagueId: LEAGUE_ID }, FAKE_SESSION);
      expect(result).toMatchObject({ year: input.year, status: 'planned' });
      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.SEASON_CREATED,
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'season',
          entityId: SEASON_ID,
          changedFields: ['name', 'year', 'status'],
        },
        FAKE_SESSION,
      );
    });

    it('does not list the name when the season has none', async () => {
      await service.create(LEAGUE_ID, buildUnnamedSeasonInput(), CONTEXT);

      expect(recorded()[0]?.changedFields).toEqual(['year', 'status']);
    });

    it('answers 404 ORGANIZATION_NOT_FOUND and writes nothing when the league is missing', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.create(LEAGUE_ID, buildSeasonInput(), CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
      expect(repository.create).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('turns a duplicate key into 409 SEASON_YEAR_TAKEN', async () => {
      repository.create.mockRejectedValue(new DuplicateKeyError(['leagueId', 'year']));

      const error = await errorOf(service.create(LEAGUE_ID, buildSeasonInput(), CONTEXT));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'SEASON_YEAR_TAKEN', status: 409 });
    });

    it('lets any other error propagate unchanged', async () => {
      const original = new Error('fake failure');
      repository.create.mockRejectedValue(original);

      expect(await errorOf(service.create(LEAGUE_ID, buildSeasonInput(), CONTEXT))).toBe(original);
    });
  });

  describe('reads', () => {
    it('returns a page with the filter passed to the repository', async () => {
      const records = [buildRecord()];
      repository.findPage.mockResolvedValue({ items: records, total: 3 });

      const result = await service.findPage(LEAGUE_ID, { status: 'active' }, { page: 2, limit: 1 });

      expect(repository.findPage).toHaveBeenCalledWith(LEAGUE_ID, { status: 'active' }, { page: 2, limit: 1 });
      expect(result).toEqual({ items: records, total: 3, page: 2, limit: 1 });
    });

    it('returns the season found by id', async () => {
      expect(await service.findById(LEAGUE_ID, SEASON_ID)).toEqual(buildRecord());
    });

    it("reads with the caller's session when given one", async () => {
      await service.findById(LEAGUE_ID, SEASON_ID, FAKE_SESSION);

      expect(repository.findById).toHaveBeenCalledWith(LEAGUE_ID, SEASON_ID, FAKE_SESSION);
    });

    it('answers 404 SEASON_NOT_FOUND when findById finds nothing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.findById(LEAGUE_ID, SEASON_ID));

      expect(error).toMatchObject({ code: 'SEASON_NOT_FOUND', status: 404 });
    });
  });

  describe('update', () => {
    it('renames the season and records season.updated with the field name only', async () => {
      const result = await service.update(LEAGUE_ID, SEASON_ID, { name: 'Fake renamed' }, CONTEXT);

      expect(leagueContext.assertLeagueExists).toHaveBeenCalledWith(LEAGUE_ID, FAKE_SESSION);
      expect(repository.update).toHaveBeenCalledWith(LEAGUE_ID, SEASON_ID, { name: 'Fake renamed' }, FAKE_SESSION);
      expect(result.name).toBe('Fake renamed');
      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'season.updated', changedFields: ['name'], entityId: SEASON_ID }),
      ]);
    });

    it('removes the name with null', async () => {
      const result = await service.update(LEAGUE_ID, SEASON_ID, { name: null }, CONTEXT);

      expect(repository.update).toHaveBeenCalledWith(LEAGUE_ID, SEASON_ID, { name: null }, FAKE_SESSION);
      expect(result).not.toHaveProperty('name');
    });

    it.each([
      ['the same name', { name: 'Fake Season' }, buildRecord()],
      ['null on a season without name', { name: null }, buildRecord({ name: undefined })],
      ['no field', {}, buildRecord()],
    ])('writes and records nothing for %s', async (_label, input: UpdateSeasonInput, current) => {
      repository.findById.mockResolvedValue(current);

      const result = await service.update(LEAGUE_ID, SEASON_ID, input, CONTEXT);

      expect(result).toEqual(current);
      expect(repository.update).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 404 SEASON_NOT_FOUND when the season is missing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, SEASON_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'SEASON_NOT_FOUND', status: 404 });
    });

    it('answers 404 SEASON_NOT_FOUND when the season disappears before the write', async () => {
      repository.update.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, SEASON_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'SEASON_NOT_FOUND', status: 404 });
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('checks the league before reading the season', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.update(LEAGUE_ID, SEASON_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND' });
      expect(repository.findById).not.toHaveBeenCalled();
    });
  });

  describe('changeStatus', () => {
    const allowed: [SeasonStatus, SeasonStatus][] = [
      ['planned', 'active'],
      ['active', 'finished'],
    ];
    const denied: [SeasonStatus, SeasonStatus][] = [
      ['planned', 'planned'],
      ['planned', 'finished'],
      ['active', 'planned'],
      ['active', 'active'],
      ['finished', 'planned'],
      ['finished', 'active'],
      ['finished', 'finished'],
    ];

    it.each(allowed)('moves %s → %s and records season.statusChanged', async (from, to) => {
      repository.findById.mockResolvedValue(buildRecord({ status: from }));

      const result = await service.changeStatus(LEAGUE_ID, SEASON_ID, to, CONTEXT);

      expect(repository.setStatus).toHaveBeenCalledWith(LEAGUE_ID, SEASON_ID, to, FAKE_SESSION);
      expect(result.status).toBe(to);
      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'season.statusChanged', changedFields: ['status'], entityId: SEASON_ID }),
      ]);
    });

    it.each(denied)('answers 409 SEASON_STATUS_TRANSITION_INVALID for %s → %s', async (from, to) => {
      repository.findById.mockResolvedValue(buildRecord({ status: from }));

      const error = await errorOf(service.changeStatus(LEAGUE_ID, SEASON_ID, to, CONTEXT));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'SEASON_STATUS_TRANSITION_INVALID', status: 409 });
      expect(repository.setStatus).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 404 SEASON_NOT_FOUND when the season is missing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.changeStatus(LEAGUE_ID, SEASON_ID, 'active', CONTEXT));

      expect(error).toMatchObject({ code: 'SEASON_NOT_FOUND', status: 404 });
    });

    it('answers 404 SEASON_NOT_FOUND when the season disappears before the write', async () => {
      repository.setStatus.mockResolvedValue(null);

      const error = await errorOf(service.changeStatus(LEAGUE_ID, SEASON_ID, 'active', CONTEXT));

      expect(error).toMatchObject({ code: 'SEASON_NOT_FOUND', status: 404 });
      expect(auditLog.record).not.toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    it('locks the season, asks the usage port inside the transaction, deletes and records season.deleted', async () => {
      await service.delete(LEAGUE_ID, SEASON_ID, CONTEXT);

      expect(repository.bumpRevision).toHaveBeenCalledWith(LEAGUE_ID, SEASON_ID, FAKE_SESSION);
      expect(hasTournaments).toHaveBeenCalledWith(LEAGUE_ID, SEASON_ID, FAKE_SESSION);
      expect(repository.bumpRevision.mock.invocationCallOrder[0]).toBeLessThan(
        hasTournaments.mock.invocationCallOrder[0] ?? 0,
      );
      expect(repository.delete).toHaveBeenCalledWith(LEAGUE_ID, SEASON_ID, FAKE_SESSION);
      expect(recorded()).toEqual([expect.objectContaining({ action: 'season.deleted', entityId: SEASON_ID })]);
      expect(recorded()[0]).not.toHaveProperty('changedFields');
    });

    it('answers 409 SEASON_HAS_TOURNAMENTS and deletes nothing when the port finds tournaments', async () => {
      hasTournaments.mockResolvedValue(true);

      const error = await errorOf(service.delete(LEAGUE_ID, SEASON_ID, CONTEXT));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'SEASON_HAS_TOURNAMENTS', status: 409 });
      expect(repository.delete).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 404 SEASON_NOT_FOUND without asking the port when the season is missing', async () => {
      repository.bumpRevision.mockResolvedValue(null);

      const error = await errorOf(service.delete(LEAGUE_ID, SEASON_ID, CONTEXT));

      expect(error).toMatchObject({ code: 'SEASON_NOT_FOUND', status: 404 });
      expect(hasTournaments).not.toHaveBeenCalled();
    });

    it('answers 404 SEASON_NOT_FOUND when the delete removes nothing', async () => {
      repository.delete.mockResolvedValue(false);

      const error = await errorOf(service.delete(LEAGUE_ID, SEASON_ID, CONTEXT));

      expect(error).toMatchObject({ code: 'SEASON_NOT_FOUND', status: 404 });
      expect(auditLog.record).not.toHaveBeenCalled();
    });
  });

  describe('lockOpenSeason', () => {
    it.each(['planned', 'active'] as const)(
      'increases the revision with the session and returns a %s season',
      async (status) => {
        repository.bumpRevision.mockResolvedValue(buildRecord({ status }));

        const result = await service.lockOpenSeason(LEAGUE_ID, SEASON_ID, FAKE_SESSION);

        expect(repository.bumpRevision).toHaveBeenCalledWith(LEAGUE_ID, SEASON_ID, FAKE_SESSION);
        expect(result).toMatchObject({ id: SEASON_ID, year: 2026, status });
      },
    );

    it('answers 409 SEASON_FINISHED for a finished season', async () => {
      repository.bumpRevision.mockResolvedValue(buildRecord({ status: 'finished' }));

      const error = await errorOf(service.lockOpenSeason(LEAGUE_ID, SEASON_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'SEASON_FINISHED', status: 409 });
    });

    it('answers 404 SEASON_NOT_FOUND for a missing season or one of another league', async () => {
      repository.bumpRevision.mockResolvedValue(null);

      const error = await errorOf(service.lockOpenSeason(LEAGUE_ID, SEASON_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'SEASON_NOT_FOUND', status: 404 });
    });

    it('answers 404 SEASON_NOT_FOUND for an invalid id without querying', async () => {
      const error = await errorOf(service.lockOpenSeason(LEAGUE_ID, 'fake-id', FAKE_SESSION));

      expect(error).toMatchObject({ code: 'SEASON_NOT_FOUND', status: 404 });
      expect(repository.bumpRevision).not.toHaveBeenCalled();
    });
  });
});
