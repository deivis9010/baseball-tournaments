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
import { CategoriesRepository } from '../../../../src/modules/categories/categories.repository';
import { CategoriesService } from '../../../../src/modules/categories/categories.service';
import type {
  CategoryListFilter,
  CategoryRecord,
  CreateCategoryData,
  UpdateCategoryInput,
} from '../../../../src/modules/categories/categories.types';
import { CATEGORY_USAGE, type CategoryUsage, NoCategoryUsage } from '../../../../src/modules/categories/category-usage';
import { BASEBALL_AUDIT_ACTIONS } from '../../../../src/modules/league/baseball-audit-actions';
import { LeagueContextService } from '../../../../src/modules/league/league-context.service';
import { buildCategoryInput } from '../../../builders/category.builder';

const CATEGORY_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a71';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID }, requestId: 'fake-request-1' };

type RepositoryPort = Pick<CategoriesRepository, 'create' | 'findById' | 'findPage' | 'update' | 'delete'>;

function buildRecord(overrides: Partial<CategoryRecord> = {}): CategoryRecord {
  return {
    id: CATEGORY_ID,
    leagueId: LEAGUE_ID,
    name: 'Fake Aluminum',
    slug: 'fake-aluminum',
    description: 'Fake description',
    active: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function fakeRepository(): jest.Mocked<RepositoryPort> {
  return {
    create: jest.fn((data: CreateCategoryData, _session?: ClientSession) =>
      Promise.resolve(buildRecord({ ...data, active: true })),
    ),
    findById: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<CategoryRecord | null>(buildRecord()),
    ),
    findPage: jest.fn((_leagueId: string, _filter: CategoryListFilter, _request: PageRequest) =>
      Promise.resolve<Page<CategoryRecord>>({ items: [], total: 0 }),
    ),
    update: jest.fn((_leagueId: string, _id: string, patch: UpdateCategoryInput, _session?: ClientSession) =>
      Promise.resolve<CategoryRecord | null>(
        buildRecord({
          ...(patch.name === undefined ? {} : { name: patch.name }),
          ...(patch.active === undefined ? {} : { active: patch.active }),
        }),
      ),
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

describe('CategoriesService', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let leagueContext: jest.Mocked<Pick<LeagueContextService, 'assertLeagueExists'>>;
  let auditLog: jest.Mocked<Pick<AuditLogService, 'record'>>;
  let isInUse: jest.Mock<CategoryUsage['isInUse']>;
  let service: CategoriesService;

  /** The entries recorded so far, without the session argument. */
  function recorded(): AuditLogEntry[] {
    return auditLog.record.mock.calls.map(([entry]) => entry);
  }

  beforeEach(async () => {
    repository = fakeRepository();
    leagueContext = { assertLeagueExists: jest.fn(() => Promise.resolve()) };
    auditLog = {
      record: jest.fn((entry: AuditLogEntry) =>
        Promise.resolve({ ...entry, id: CATEGORY_ID, at: CREATED_AT } as AuditLogRecord),
      ),
    };
    isInUse = jest.fn<CategoryUsage['isInUse']>(() => Promise.resolve(false));
    const usage: CategoryUsage = { isInUse };
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        CategoriesService,
        { provide: CategoriesRepository, useValue: repository },
        { provide: LeagueContextService, useValue: leagueContext },
        { provide: AuditLogService, useValue: auditLog },
        { provide: TransactionRunner, useValue: transactions },
        { provide: CATEGORY_USAGE, useValue: usage },
      ],
    }).compile();
    service = moduleRef.get(CategoriesService);
  });

  describe('create', () => {
    it('checks the league inside the transaction, creates the category and records category.created', async () => {
      const input = buildCategoryInput();

      const result = await service.create(LEAGUE_ID, input, CONTEXT);

      expect(leagueContext.assertLeagueExists).toHaveBeenCalledWith(LEAGUE_ID, FAKE_SESSION);
      expect(repository.create).toHaveBeenCalledWith({ ...input, leagueId: LEAGUE_ID }, FAKE_SESSION);
      expect(result).toMatchObject({ name: input.name, active: true });
      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.CATEGORY_CREATED,
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'category',
          entityId: CATEGORY_ID,
          changedFields: ['name', 'slug', 'description', 'active'],
        },
        FAKE_SESSION,
      );
    });

    it('lists only the fields it stored', async () => {
      await service.create(LEAGUE_ID, { name: 'Fake Wood' }, CONTEXT);

      expect(recorded()[0]?.changedFields).toEqual(['name', 'active']);
    });

    it('answers 404 ORGANIZATION_NOT_FOUND and writes nothing when the league is missing', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.create(LEAGUE_ID, buildCategoryInput(), CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
      expect(repository.create).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it.each([
      [['leagueId', 'name'], 'CATEGORY_NAME_TAKEN'],
      [['leagueId', 'slug'], 'CATEGORY_SLUG_TAKEN'],
      [[], 'CATEGORY_NAME_TAKEN'],
    ])('turns a duplicate key on %j into 409 %s', async (fields, code) => {
      repository.create.mockRejectedValue(new DuplicateKeyError(fields));

      const error = await errorOf(service.create(LEAGUE_ID, buildCategoryInput(), CONTEXT));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code, status: 409 });
    });

    it('lets any other error propagate unchanged', async () => {
      const original = new Error('fake failure');
      repository.create.mockRejectedValue(original);

      expect(await errorOf(service.create(LEAGUE_ID, buildCategoryInput(), CONTEXT))).toBe(original);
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

    it('returns the category found by id', async () => {
      expect(await service.findById(LEAGUE_ID, CATEGORY_ID)).toEqual(buildRecord());
    });

    it('answers 404 CATEGORY_NOT_FOUND when findById finds nothing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.findById(LEAGUE_ID, CATEGORY_ID));

      expect(error).toMatchObject({ code: 'CATEGORY_NOT_FOUND', status: 404 });
    });
  });

  describe('update', () => {
    it('writes only the changed fields and records category.updated with their names', async () => {
      const result = await service.update(
        LEAGUE_ID,
        CATEGORY_ID,
        { name: 'Fake renamed', slug: 'fake-aluminum', description: null },
        CONTEXT,
      );

      expect(repository.update).toHaveBeenCalledWith(
        LEAGUE_ID,
        CATEGORY_ID,
        { name: 'Fake renamed', description: null },
        FAKE_SESSION,
      );
      expect(result.name).toBe('Fake renamed');
      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'category.updated', changedFields: ['name', 'description'] }),
      ]);
    });

    it('records category.deactivated for active: false', async () => {
      await service.update(LEAGUE_ID, CATEGORY_ID, { active: false }, CONTEXT);

      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'category.deactivated', changedFields: ['active'], entityId: CATEGORY_ID }),
      ]);
    });

    it('records category.activated for active: true on an inactive category', async () => {
      repository.findById.mockResolvedValue(buildRecord({ active: false }));

      await service.update(LEAGUE_ID, CATEGORY_ID, { active: true }, CONTEXT);

      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'category.activated', changedFields: ['active'] }),
      ]);
    });

    it('records one entry where the activation action wins and every changed field is listed', async () => {
      await service.update(LEAGUE_ID, CATEGORY_ID, { name: 'Fake renamed', active: false }, CONTEXT);

      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'category.deactivated', changedFields: ['name', 'active'] }),
      ]);
    });

    it('writes and records nothing when no field changes', async () => {
      const result = await service.update(
        LEAGUE_ID,
        CATEGORY_ID,
        { name: 'Fake Aluminum', active: true, slug: 'fake-aluminum' },
        CONTEXT,
      );

      expect(result).toEqual(buildRecord());
      expect(repository.update).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('treats removing a field the category does not have as no change', async () => {
      repository.findById.mockResolvedValue(buildRecord({ slug: undefined, description: undefined }));

      await service.update(LEAGUE_ID, CATEGORY_ID, { slug: null, description: null }, CONTEXT);

      expect(repository.update).not.toHaveBeenCalled();
    });

    it('answers 404 CATEGORY_NOT_FOUND when the category is missing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, CATEGORY_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'CATEGORY_NOT_FOUND', status: 404 });
    });

    it('answers 404 CATEGORY_NOT_FOUND when the category disappears before the write', async () => {
      repository.update.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, CATEGORY_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'CATEGORY_NOT_FOUND', status: 404 });
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 409 CATEGORY_SLUG_TAKEN for a duplicate slug', async () => {
      repository.update.mockRejectedValue(new DuplicateKeyError(['leagueId', 'slug']));

      const error = await errorOf(service.update(LEAGUE_ID, CATEGORY_ID, { slug: 'fake-taken' }, CONTEXT));

      expect(error).toMatchObject({ code: 'CATEGORY_SLUG_TAKEN', status: 409 });
    });

    it('checks the league before reading the category', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.update(LEAGUE_ID, CATEGORY_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND' });
      expect(repository.findById).not.toHaveBeenCalled();
    });
  });

  describe('delete', () => {
    it('asks the usage port inside the transaction, deletes and records category.deleted', async () => {
      await service.delete(LEAGUE_ID, CATEGORY_ID, CONTEXT);

      expect(isInUse).toHaveBeenCalledWith(LEAGUE_ID, CATEGORY_ID, FAKE_SESSION);
      expect(repository.delete).toHaveBeenCalledWith(LEAGUE_ID, CATEGORY_ID, FAKE_SESSION);
      expect(recorded()).toEqual([expect.objectContaining({ action: 'category.deleted', entityId: CATEGORY_ID })]);
      expect(recorded()[0]).not.toHaveProperty('changedFields');
    });

    it('answers 409 CATEGORY_IN_USE and deletes nothing when the port says it is in use', async () => {
      isInUse.mockResolvedValue(true);

      const error = await errorOf(service.delete(LEAGUE_ID, CATEGORY_ID, CONTEXT));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'CATEGORY_IN_USE', status: 409 });
      expect(repository.delete).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 404 CATEGORY_NOT_FOUND without asking the port when the category is missing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.delete(LEAGUE_ID, CATEGORY_ID, CONTEXT));

      expect(error).toMatchObject({ code: 'CATEGORY_NOT_FOUND', status: 404 });
      expect(isInUse).not.toHaveBeenCalled();
    });

    it('answers 404 CATEGORY_NOT_FOUND when the delete removes nothing', async () => {
      repository.delete.mockResolvedValue(false);

      const error = await errorOf(service.delete(LEAGUE_ID, CATEGORY_ID, CONTEXT));

      expect(error).toMatchObject({ code: 'CATEGORY_NOT_FOUND', status: 404 });
      expect(auditLog.record).not.toHaveBeenCalled();
    });
  });

  describe('assertActiveInLeague', () => {
    it('resolves for an active category of the league, reading with the session', async () => {
      await expect(service.assertActiveInLeague(LEAGUE_ID, CATEGORY_ID, FAKE_SESSION)).resolves.toBeUndefined();

      expect(repository.findById).toHaveBeenCalledWith(LEAGUE_ID, CATEGORY_ID, FAKE_SESSION);
    });

    it('answers 409 CATEGORY_INACTIVE for an inactive category', async () => {
      repository.findById.mockResolvedValue(buildRecord({ active: false }));

      const error = await errorOf(service.assertActiveInLeague(LEAGUE_ID, CATEGORY_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'CATEGORY_INACTIVE', status: 409 });
    });

    it('answers 404 CATEGORY_NOT_FOUND for a missing category or one of another league', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.assertActiveInLeague(LEAGUE_ID, CATEGORY_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'CATEGORY_NOT_FOUND', status: 404 });
    });

    it('answers 404 CATEGORY_NOT_FOUND for an invalid id without querying', async () => {
      const error = await errorOf(service.assertActiveInLeague(LEAGUE_ID, 'fake-id', FAKE_SESSION));

      expect(error).toMatchObject({ code: 'CATEGORY_NOT_FOUND', status: 404 });
      expect(repository.findById).not.toHaveBeenCalled();
    });
  });
});

describe('NoCategoryUsage', () => {
  it('never reports a category as in use', async () => {
    await expect(new NoCategoryUsage().isInUse(LEAGUE_ID, CATEGORY_ID, FAKE_SESSION)).resolves.toBe(false);
  });
});
