import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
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
import { UmpiresRepository } from '../../../../src/modules/umpires/umpires.repository';
import { UmpiresService } from '../../../../src/modules/umpires/umpires.service';
import type {
  CreateUmpireData,
  UmpireListFilter,
  UmpireRecord,
  UpdateUmpireInput,
} from '../../../../src/modules/umpires/umpires.types';
import { buildUmpireInput } from '../../../builders/umpire.builder';

const UMPIRE_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a71';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID }, requestId: 'fake-request-1' };

type RepositoryPort = Pick<
  UmpiresRepository,
  'create' | 'findById' | 'findByIds' | 'findPage' | 'update' | 'bumpRevision'
>;

function buildRecord(overrides: Partial<UmpireRecord> = {}): UmpireRecord {
  return {
    id: UMPIRE_ID,
    leagueId: LEAGUE_ID,
    name: 'Fake Umpire',
    active: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function fakeRepository(): jest.Mocked<RepositoryPort> {
  return {
    create: jest.fn((data: CreateUmpireData, _session?: ClientSession) =>
      Promise.resolve(buildRecord({ ...data, active: true })),
    ),
    findById: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<UmpireRecord | null>(buildRecord()),
    ),
    findByIds: jest.fn((_leagueId: string, _ids: readonly string[], _session?: ClientSession) =>
      Promise.resolve([buildRecord()]),
    ),
    findPage: jest.fn((_leagueId: string, _filter: UmpireListFilter, _request: PageRequest) =>
      Promise.resolve<Page<UmpireRecord>>({ items: [], total: 0 }),
    ),
    update: jest.fn((_leagueId: string, _id: string, patch: UpdateUmpireInput, _session?: ClientSession) =>
      Promise.resolve<UmpireRecord | null>(buildRecord({ ...patch })),
    ),
    bumpRevision: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<UmpireRecord | null>(buildRecord()),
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

describe('UmpiresService', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let leagueContext: jest.Mocked<Pick<LeagueContextService, 'assertLeagueExists'>>;
  let auditLog: jest.Mocked<Pick<AuditLogService, 'record'>>;
  let service: UmpiresService;

  /** The entries recorded so far, without the session argument. */
  function recorded(): AuditLogEntry[] {
    return auditLog.record.mock.calls.map(([entry]) => entry);
  }

  beforeEach(async () => {
    repository = fakeRepository();
    leagueContext = { assertLeagueExists: jest.fn(() => Promise.resolve()) };
    auditLog = {
      record: jest.fn((entry: AuditLogEntry) =>
        Promise.resolve({ ...entry, id: UMPIRE_ID, at: CREATED_AT } as AuditLogRecord),
      ),
    };
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        UmpiresService,
        { provide: UmpiresRepository, useValue: repository },
        { provide: LeagueContextService, useValue: leagueContext },
        { provide: AuditLogService, useValue: auditLog },
        { provide: TransactionRunner, useValue: transactions },
      ],
    }).compile();
    service = moduleRef.get(UmpiresService);
  });

  describe('create', () => {
    it('checks the league inside the transaction, creates the umpire and records umpire.created', async () => {
      const input = buildUmpireInput();

      const result = await service.create(LEAGUE_ID, input, CONTEXT);

      expect(leagueContext.assertLeagueExists).toHaveBeenCalledWith(LEAGUE_ID, FAKE_SESSION);
      expect(repository.create).toHaveBeenCalledWith({ ...input, leagueId: LEAGUE_ID }, FAKE_SESSION);
      expect(result).toMatchObject({ name: input.name, active: true });
      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.UMPIRE_CREATED,
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'umpire',
          entityId: UMPIRE_ID,
          changedFields: ['name', 'active'],
        },
        FAKE_SESSION,
      );
    });

    it('answers 404 ORGANIZATION_NOT_FOUND and writes nothing when the league is missing', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.create(LEAGUE_ID, buildUmpireInput(), CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
      expect(repository.create).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('turns a duplicate key into 409 UMPIRE_NAME_TAKEN', async () => {
      repository.create.mockRejectedValue(new DuplicateKeyError(['leagueId', 'name']));

      const error = await errorOf(service.create(LEAGUE_ID, buildUmpireInput(), CONTEXT));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'UMPIRE_NAME_TAKEN', status: 409 });
    });

    it('lets any other error propagate unchanged', async () => {
      const original = new Error('fake failure');
      repository.create.mockRejectedValue(original);

      expect(await errorOf(service.create(LEAGUE_ID, buildUmpireInput(), CONTEXT))).toBe(original);
    });
  });

  describe('reads', () => {
    it('returns a page with the filter passed to the repository', async () => {
      const records = [buildRecord()];
      repository.findPage.mockResolvedValue({ items: records, total: 3 });

      const result = await service.findPage(LEAGUE_ID, { active: false }, { page: 2, limit: 1 });

      expect(repository.findPage).toHaveBeenCalledWith(LEAGUE_ID, { active: false }, { page: 2, limit: 1 });
      expect(result).toEqual({ items: records, total: 3, page: 2, limit: 1 });
    });

    it('returns the umpire found by id', async () => {
      expect(await service.findById(LEAGUE_ID, UMPIRE_ID)).toEqual(buildRecord());
    });

    it('answers 404 UMPIRE_NOT_FOUND when findById finds nothing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.findById(LEAGUE_ID, UMPIRE_ID));

      expect(error).toMatchObject({ code: 'UMPIRE_NOT_FOUND', status: 404 });
    });
  });

  describe('update', () => {
    it('writes the new name and records umpire.updated with the field name', async () => {
      const result = await service.update(LEAGUE_ID, UMPIRE_ID, { name: 'Fake renamed', active: true }, CONTEXT);

      expect(repository.update).toHaveBeenCalledWith(LEAGUE_ID, UMPIRE_ID, { name: 'Fake renamed' }, FAKE_SESSION);
      expect(result.name).toBe('Fake renamed');
      expect(recorded()).toEqual([expect.objectContaining({ action: 'umpire.updated', changedFields: ['name'] })]);
    });

    it('records umpire.deactivated for active: false', async () => {
      await service.update(LEAGUE_ID, UMPIRE_ID, { active: false }, CONTEXT);

      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'umpire.deactivated', changedFields: ['active'], entityId: UMPIRE_ID }),
      ]);
    });

    it('records umpire.activated for active: true on an inactive umpire', async () => {
      repository.findById.mockResolvedValue(buildRecord({ active: false }));

      await service.update(LEAGUE_ID, UMPIRE_ID, { active: true }, CONTEXT);

      expect(recorded()).toEqual([expect.objectContaining({ action: 'umpire.activated', changedFields: ['active'] })]);
    });

    it('records one entry where the activation action wins and every changed field is listed', async () => {
      await service.update(LEAGUE_ID, UMPIRE_ID, { name: 'Fake renamed', active: false }, CONTEXT);

      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'umpire.deactivated', changedFields: ['name', 'active'] }),
      ]);
    });

    it('writes and records nothing when no field changes', async () => {
      const result = await service.update(LEAGUE_ID, UMPIRE_ID, { name: 'Fake Umpire', active: true }, CONTEXT);

      expect(result).toEqual(buildRecord());
      expect(repository.update).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('writes with the stored id and records it', async () => {
      await service.update(LEAGUE_ID, UMPIRE_ID.toUpperCase(), { name: 'Fake renamed' }, CONTEXT);

      expect(repository.update).toHaveBeenCalledWith(LEAGUE_ID, UMPIRE_ID, { name: 'Fake renamed' }, FAKE_SESSION);
      expect(recorded()[0]?.entityId).toBe(UMPIRE_ID);
    });

    it('answers 404 UMPIRE_NOT_FOUND when the umpire is missing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, UMPIRE_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'UMPIRE_NOT_FOUND', status: 404 });
    });

    it('answers 404 UMPIRE_NOT_FOUND when the umpire disappears before the write', async () => {
      repository.update.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, UMPIRE_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'UMPIRE_NOT_FOUND', status: 404 });
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 409 UMPIRE_NAME_TAKEN for a duplicate name', async () => {
      repository.update.mockRejectedValue(new DuplicateKeyError(['leagueId', 'name']));

      const error = await errorOf(service.update(LEAGUE_ID, UMPIRE_ID, { name: 'Fake taken' }, CONTEXT));

      expect(error).toMatchObject({ code: 'UMPIRE_NAME_TAKEN', status: 409 });
    });

    it('checks the league before reading the umpire', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.update(LEAGUE_ID, UMPIRE_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND' });
      expect(repository.findById).not.toHaveBeenCalled();
    });
  });

  describe('lockActiveUmpire', () => {
    it('increases the revision with the session and returns an active umpire of the league', async () => {
      const locked = await service.lockActiveUmpire(LEAGUE_ID, UMPIRE_ID, FAKE_SESSION);

      expect(repository.bumpRevision).toHaveBeenCalledWith(LEAGUE_ID, UMPIRE_ID, FAKE_SESSION);
      expect(locked).toEqual(buildRecord());
    });

    it('answers 409 UMPIRE_INACTIVE for an inactive umpire', async () => {
      repository.bumpRevision.mockResolvedValue(buildRecord({ active: false }));

      const error = await errorOf(service.lockActiveUmpire(LEAGUE_ID, UMPIRE_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'UMPIRE_INACTIVE', status: 409 });
    });

    it('answers 404 UMPIRE_NOT_FOUND for a missing umpire or one of another league', async () => {
      repository.bumpRevision.mockResolvedValue(null);

      const error = await errorOf(service.lockActiveUmpire(LEAGUE_ID, UMPIRE_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'UMPIRE_NOT_FOUND', status: 404 });
    });

    it('answers 404 UMPIRE_NOT_FOUND for an invalid id without querying', async () => {
      const error = await errorOf(service.lockActiveUmpire(LEAGUE_ID, 'fake-id', FAKE_SESSION));

      expect(error).toMatchObject({ code: 'UMPIRE_NOT_FOUND', status: 404 });
      expect(repository.bumpRevision).not.toHaveBeenCalled();
    });
  });

  describe('lockUmpire', () => {
    it('locks an inactive umpire too, with the session', async () => {
      repository.bumpRevision.mockResolvedValue(buildRecord({ active: false }));

      const locked = await service.lockUmpire(LEAGUE_ID, UMPIRE_ID, FAKE_SESSION);

      expect(repository.bumpRevision).toHaveBeenCalledWith(LEAGUE_ID, UMPIRE_ID, FAKE_SESSION);
      expect(locked).toEqual(buildRecord({ active: false }));
    });

    it('answers 404 UMPIRE_NOT_FOUND for a missing umpire or one of another league', async () => {
      repository.bumpRevision.mockResolvedValue(null);

      const error = await errorOf(service.lockUmpire(LEAGUE_ID, UMPIRE_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'UMPIRE_NOT_FOUND', status: 404 });
    });
  });

  describe('findByIds', () => {
    it('reads the umpires of the league among the ids, with the session', async () => {
      const found = await service.findByIds(LEAGUE_ID, [UMPIRE_ID], FAKE_SESSION);

      expect(repository.findByIds).toHaveBeenCalledWith(LEAGUE_ID, [UMPIRE_ID], FAKE_SESSION);
      expect(found).toEqual([buildRecord()]);
    });
  });
});
