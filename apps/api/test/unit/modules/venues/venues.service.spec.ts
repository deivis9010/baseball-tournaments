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
import { VenuesRepository } from '../../../../src/modules/venues/venues.repository';
import { VenuesService } from '../../../../src/modules/venues/venues.service';
import type {
  CreateVenueData,
  UpdateVenueInput,
  VenueListFilter,
  VenueRecord,
} from '../../../../src/modules/venues/venues.types';
import { buildVenueInput } from '../../../builders/venue.builder';

const VENUE_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a71';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID }, requestId: 'fake-request-1' };

type RepositoryPort = Pick<VenuesRepository, 'create' | 'findById' | 'findPage' | 'update' | 'bumpRevision'>;

function buildRecord(overrides: Partial<VenueRecord> = {}): VenueRecord {
  return {
    id: VENUE_ID,
    leagueId: LEAGUE_ID,
    name: 'Fake Ballpark',
    address: 'Fake address',
    location: { latitude: 0, longitude: 0 },
    active: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function fakeRepository(): jest.Mocked<RepositoryPort> {
  return {
    create: jest.fn((data: CreateVenueData, _session?: ClientSession) =>
      Promise.resolve(buildRecord({ ...data, active: true })),
    ),
    findById: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<VenueRecord | null>(buildRecord()),
    ),
    findPage: jest.fn((_leagueId: string, _filter: VenueListFilter, _request: PageRequest) =>
      Promise.resolve<Page<VenueRecord>>({ items: [], total: 0 }),
    ),
    update: jest.fn((_leagueId: string, _id: string, patch: UpdateVenueInput, _session?: ClientSession) =>
      Promise.resolve<VenueRecord | null>(
        buildRecord({
          ...(patch.name === undefined ? {} : { name: patch.name }),
          ...(patch.active === undefined ? {} : { active: patch.active }),
        }),
      ),
    ),
    bumpRevision: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<VenueRecord | null>(buildRecord()),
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

describe('VenuesService', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let leagueContext: jest.Mocked<Pick<LeagueContextService, 'assertLeagueExists'>>;
  let auditLog: jest.Mocked<Pick<AuditLogService, 'record'>>;
  let service: VenuesService;

  /** The entries recorded so far, without the session argument. */
  function recorded(): AuditLogEntry[] {
    return auditLog.record.mock.calls.map(([entry]) => entry);
  }

  beforeEach(async () => {
    repository = fakeRepository();
    leagueContext = { assertLeagueExists: jest.fn(() => Promise.resolve()) };
    auditLog = {
      record: jest.fn((entry: AuditLogEntry) =>
        Promise.resolve({ ...entry, id: VENUE_ID, at: CREATED_AT } as AuditLogRecord),
      ),
    };
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        VenuesService,
        { provide: VenuesRepository, useValue: repository },
        { provide: LeagueContextService, useValue: leagueContext },
        { provide: AuditLogService, useValue: auditLog },
        { provide: TransactionRunner, useValue: transactions },
      ],
    }).compile();
    service = moduleRef.get(VenuesService);
  });

  describe('create', () => {
    it('checks the league inside the transaction, creates the venue and records venue.created', async () => {
      const input = buildVenueInput();

      const result = await service.create(LEAGUE_ID, input, CONTEXT);

      expect(leagueContext.assertLeagueExists).toHaveBeenCalledWith(LEAGUE_ID, FAKE_SESSION);
      expect(repository.create).toHaveBeenCalledWith({ ...input, leagueId: LEAGUE_ID }, FAKE_SESSION);
      expect(result).toMatchObject({ name: input.name, active: true });
      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.VENUE_CREATED,
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'venue',
          entityId: VENUE_ID,
          changedFields: ['name', 'address', 'location', 'active'],
        },
        FAKE_SESSION,
      );
    });

    it('lists only the fields it stored', async () => {
      await service.create(LEAGUE_ID, { name: 'Fake Field' }, CONTEXT);

      expect(recorded()[0]?.changedFields).toEqual(['name', 'active']);
    });

    it('answers 404 ORGANIZATION_NOT_FOUND and writes nothing when the league is missing', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.create(LEAGUE_ID, buildVenueInput(), CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
      expect(repository.create).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('turns a duplicate key into 409 VENUE_NAME_TAKEN', async () => {
      repository.create.mockRejectedValue(new DuplicateKeyError(['leagueId', 'name']));

      const error = await errorOf(service.create(LEAGUE_ID, buildVenueInput(), CONTEXT));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code: 'VENUE_NAME_TAKEN', status: 409 });
    });

    it('lets any other error propagate unchanged', async () => {
      const original = new Error('fake failure');
      repository.create.mockRejectedValue(original);

      expect(await errorOf(service.create(LEAGUE_ID, buildVenueInput(), CONTEXT))).toBe(original);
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

    it('returns the venue found by id', async () => {
      expect(await service.findById(LEAGUE_ID, VENUE_ID)).toEqual(buildRecord());
    });

    it('answers 404 VENUE_NOT_FOUND when findById finds nothing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.findById(LEAGUE_ID, VENUE_ID));

      expect(error).toMatchObject({ code: 'VENUE_NOT_FOUND', status: 404 });
    });
  });

  describe('update', () => {
    it('writes only the changed fields and records venue.updated with their names', async () => {
      const result = await service.update(
        LEAGUE_ID,
        VENUE_ID,
        { name: 'Fake renamed', address: null, location: { latitude: 0, longitude: 0 } },
        CONTEXT,
      );

      expect(repository.update).toHaveBeenCalledWith(
        LEAGUE_ID,
        VENUE_ID,
        { name: 'Fake renamed', address: null },
        FAKE_SESSION,
      );
      expect(result.name).toBe('Fake renamed');
      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'venue.updated', changedFields: ['name', 'address'] }),
      ]);
    });

    it.each([
      [{ latitude: 0, longitude: 1 }, 'a new longitude'],
      [{ latitude: -1, longitude: 0 }, 'a new latitude'],
      [null, 'null (remove)'],
    ])('treats the location %j (%s) as a change', async (location, _reason) => {
      await service.update(LEAGUE_ID, VENUE_ID, { location }, CONTEXT);

      expect(repository.update).toHaveBeenCalledWith(LEAGUE_ID, VENUE_ID, { location }, FAKE_SESSION);
      expect(recorded()[0]?.changedFields).toEqual(['location']);
    });

    it('treats setting a location on a venue without one as a change', async () => {
      repository.findById.mockResolvedValue(buildRecord({ location: undefined }));

      await service.update(LEAGUE_ID, VENUE_ID, { location: { latitude: 0, longitude: 0 } }, CONTEXT);

      expect(recorded()[0]?.changedFields).toEqual(['location']);
    });

    it('records venue.deactivated for active: false', async () => {
      await service.update(LEAGUE_ID, VENUE_ID, { active: false }, CONTEXT);

      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'venue.deactivated', changedFields: ['active'], entityId: VENUE_ID }),
      ]);
    });

    it('records venue.activated for active: true on an inactive venue', async () => {
      repository.findById.mockResolvedValue(buildRecord({ active: false }));

      await service.update(LEAGUE_ID, VENUE_ID, { active: true }, CONTEXT);

      expect(recorded()).toEqual([expect.objectContaining({ action: 'venue.activated', changedFields: ['active'] })]);
    });

    it('records one entry where the activation action wins and every changed field is listed', async () => {
      await service.update(LEAGUE_ID, VENUE_ID, { name: 'Fake renamed', location: null, active: false }, CONTEXT);

      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'venue.deactivated', changedFields: ['name', 'location', 'active'] }),
      ]);
    });

    it('writes and records nothing when no field changes', async () => {
      const result = await service.update(
        LEAGUE_ID,
        VENUE_ID,
        { name: 'Fake Ballpark', address: 'Fake address', location: { latitude: 0, longitude: 0 }, active: true },
        CONTEXT,
      );

      expect(result).toEqual(buildRecord());
      expect(repository.update).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('treats removing a field the venue does not have as no change', async () => {
      repository.findById.mockResolvedValue(buildRecord({ address: undefined, location: undefined }));

      await service.update(LEAGUE_ID, VENUE_ID, { address: null, location: null }, CONTEXT);

      expect(repository.update).not.toHaveBeenCalled();
    });

    it('writes with the stored id and records it', async () => {
      repository.findById.mockResolvedValue(buildRecord());

      await service.update(LEAGUE_ID, VENUE_ID.toUpperCase(), { name: 'Fake renamed' }, CONTEXT);

      expect(repository.update).toHaveBeenCalledWith(LEAGUE_ID, VENUE_ID, { name: 'Fake renamed' }, FAKE_SESSION);
      expect(recorded()[0]?.entityId).toBe(VENUE_ID);
    });

    it('answers 404 VENUE_NOT_FOUND when the venue is missing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, VENUE_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'VENUE_NOT_FOUND', status: 404 });
    });

    it('answers 404 VENUE_NOT_FOUND when the venue disappears before the write', async () => {
      repository.update.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, VENUE_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'VENUE_NOT_FOUND', status: 404 });
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 409 VENUE_NAME_TAKEN for a duplicate name', async () => {
      repository.update.mockRejectedValue(new DuplicateKeyError(['leagueId', 'name']));

      const error = await errorOf(service.update(LEAGUE_ID, VENUE_ID, { name: 'Fake taken' }, CONTEXT));

      expect(error).toMatchObject({ code: 'VENUE_NAME_TAKEN', status: 409 });
    });

    it('checks the league before reading the venue', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.update(LEAGUE_ID, VENUE_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND' });
      expect(repository.findById).not.toHaveBeenCalled();
    });
  });

  describe('lockActiveVenue', () => {
    it('increases the revision with the session and returns an active venue of the league', async () => {
      const locked = await service.lockActiveVenue(LEAGUE_ID, VENUE_ID, FAKE_SESSION);

      expect(repository.bumpRevision).toHaveBeenCalledWith(LEAGUE_ID, VENUE_ID, FAKE_SESSION);
      expect(locked).toEqual(buildRecord());
    });

    it('answers 409 VENUE_INACTIVE for an inactive venue', async () => {
      repository.bumpRevision.mockResolvedValue(buildRecord({ active: false }));

      const error = await errorOf(service.lockActiveVenue(LEAGUE_ID, VENUE_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'VENUE_INACTIVE', status: 409 });
    });

    it('answers 404 VENUE_NOT_FOUND for a missing venue or one of another league', async () => {
      repository.bumpRevision.mockResolvedValue(null);

      const error = await errorOf(service.lockActiveVenue(LEAGUE_ID, VENUE_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'VENUE_NOT_FOUND', status: 404 });
    });

    it('answers 404 VENUE_NOT_FOUND for an invalid id without querying', async () => {
      const error = await errorOf(service.lockActiveVenue(LEAGUE_ID, 'fake-id', FAKE_SESSION));

      expect(error).toMatchObject({ code: 'VENUE_NOT_FOUND', status: 404 });
      expect(repository.bumpRevision).not.toHaveBeenCalled();
    });
  });
});
