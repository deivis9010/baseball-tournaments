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
import { TeamsRepository } from '../../../../src/modules/teams/teams.repository';
import { TeamsService } from '../../../../src/modules/teams/teams.service';
import type {
  CreateTeamData,
  TeamListFilter,
  TeamRecord,
  UpdateTeamInput,
} from '../../../../src/modules/teams/teams.types';
import { buildTeamInput } from '../../../builders/team.builder';

const TEAM_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a71';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID }, requestId: 'fake-request-1' };

type RepositoryPort = Pick<
  TeamsRepository,
  'create' | 'findById' | 'findPage' | 'update' | 'bumpRevision' | 'findByIds'
>;

function buildRecord(overrides: Partial<TeamRecord> = {}): TeamRecord {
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

function fakeRepository(): jest.Mocked<RepositoryPort> {
  return {
    create: jest.fn((data: CreateTeamData, _session?: ClientSession) =>
      Promise.resolve(buildRecord({ ...data, active: true })),
    ),
    findById: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<TeamRecord | null>(buildRecord()),
    ),
    findPage: jest.fn((_leagueId: string, _filter: TeamListFilter, _request: PageRequest) =>
      Promise.resolve<Page<TeamRecord>>({ items: [], total: 0 }),
    ),
    update: jest.fn((_leagueId: string, _id: string, patch: UpdateTeamInput, _session?: ClientSession) =>
      Promise.resolve<TeamRecord | null>(buildRecord({ ...patch })),
    ),
    bumpRevision: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<TeamRecord | null>(buildRecord()),
    ),
    findByIds: jest.fn((_leagueId: string, _ids: readonly string[], _session?: ClientSession) =>
      Promise.resolve([buildRecord()]),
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

describe('TeamsService', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let leagueContext: jest.Mocked<Pick<LeagueContextService, 'assertLeagueExists'>>;
  let auditLog: jest.Mocked<Pick<AuditLogService, 'record'>>;
  let service: TeamsService;

  /** The entries recorded so far, without the session argument. */
  function recorded(): AuditLogEntry[] {
    return auditLog.record.mock.calls.map(([entry]) => entry);
  }

  beforeEach(async () => {
    repository = fakeRepository();
    leagueContext = { assertLeagueExists: jest.fn(() => Promise.resolve()) };
    auditLog = {
      record: jest.fn((entry: AuditLogEntry) =>
        Promise.resolve({ ...entry, id: TEAM_ID, at: CREATED_AT } as AuditLogRecord),
      ),
    };
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        TeamsService,
        { provide: TeamsRepository, useValue: repository },
        { provide: LeagueContextService, useValue: leagueContext },
        { provide: AuditLogService, useValue: auditLog },
        { provide: TransactionRunner, useValue: transactions },
      ],
    }).compile();
    service = moduleRef.get(TeamsService);
  });

  describe('create', () => {
    it('checks the league inside the transaction, creates the team and records team.created', async () => {
      const input = buildTeamInput();

      const result = await service.create(LEAGUE_ID, input, CONTEXT);

      expect(leagueContext.assertLeagueExists).toHaveBeenCalledWith(LEAGUE_ID, FAKE_SESSION);
      expect(repository.create).toHaveBeenCalledWith({ ...input, leagueId: LEAGUE_ID }, FAKE_SESSION);
      expect(result).toMatchObject({ name: input.name, active: true });
      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.TEAM_CREATED,
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'team',
          entityId: TEAM_ID,
          changedFields: ['name', 'slug', 'colors', 'active'],
        },
        FAKE_SESSION,
      );
    });

    it('answers 404 ORGANIZATION_NOT_FOUND and writes nothing when the league is missing', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.create(LEAGUE_ID, buildTeamInput(), CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
      expect(repository.create).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it.each([
      [['leagueId', 'name'], 'TEAM_NAME_TAKEN'],
      [['leagueId', 'slug'], 'TEAM_SLUG_TAKEN'],
      [[], 'TEAM_NAME_TAKEN'],
    ])('turns a duplicate key on %j into 409 %s', async (fields, code) => {
      repository.create.mockRejectedValue(new DuplicateKeyError(fields));

      const error = await errorOf(service.create(LEAGUE_ID, buildTeamInput(), CONTEXT));

      expect(error).toBeInstanceOf(AppError);
      expect(error).toMatchObject({ code, status: 409 });
    });

    it('lets any other error propagate unchanged', async () => {
      const original = new Error('fake failure');
      repository.create.mockRejectedValue(original);

      expect(await errorOf(service.create(LEAGUE_ID, buildTeamInput(), CONTEXT))).toBe(original);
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

    it('returns the team found by id', async () => {
      expect(await service.findById(LEAGUE_ID, TEAM_ID)).toEqual(buildRecord());
    });

    it('answers 404 TEAM_NOT_FOUND when findById finds nothing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.findById(LEAGUE_ID, TEAM_ID));

      expect(error).toMatchObject({ code: 'TEAM_NOT_FOUND', status: 404 });
    });
  });

  describe('update', () => {
    it('writes only the changed fields and records team.updated with their names', async () => {
      await service.update(
        LEAGUE_ID,
        TEAM_ID,
        { name: 'Fake Renamed', slug: 'fake-lions', colors: { primary: '#aabbcc' } },
        CONTEXT,
      );

      expect(repository.update).toHaveBeenCalledWith(
        LEAGUE_ID,
        TEAM_ID,
        { name: 'Fake Renamed', colors: { primary: '#aabbcc' } },
        FAKE_SESSION,
      );
      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'team.updated', changedFields: ['name', 'colors'] }),
      ]);
    });

    it.each([
      [{ primary: '#000000', secondary: '#112233' }, 'a new primary'],
      [{ primary: '#aabbcc', secondary: '#000000' }, 'a new secondary'],
      [{ primary: '#aabbcc' }, 'no secondary (removes it)'],
    ])('treats the colors %j (%s) as a change', async (colors, _reason) => {
      await service.update(LEAGUE_ID, TEAM_ID, { colors }, CONTEXT);

      expect(repository.update).toHaveBeenCalledWith(LEAGUE_ID, TEAM_ID, { colors }, FAKE_SESSION);
      expect(recorded()[0]?.changedFields).toEqual(['colors']);
    });

    it('treats adding a secondary color to a team without one as a change', async () => {
      repository.findById.mockResolvedValue(buildRecord({ colors: { primary: '#aabbcc' } }));

      await service.update(LEAGUE_ID, TEAM_ID, { colors: { primary: '#aabbcc', secondary: '#ffffff' } }, CONTEXT);

      expect(recorded()[0]?.changedFields).toEqual(['colors']);
    });

    it('records team.deactivated for active: false', async () => {
      await service.update(LEAGUE_ID, TEAM_ID, { active: false }, CONTEXT);

      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'team.deactivated', changedFields: ['active'], entityId: TEAM_ID }),
      ]);
    });

    it('records team.activated for active: true on an inactive team', async () => {
      repository.findById.mockResolvedValue(buildRecord({ active: false }));

      await service.update(LEAGUE_ID, TEAM_ID, { active: true }, CONTEXT);

      expect(recorded()).toEqual([expect.objectContaining({ action: 'team.activated', changedFields: ['active'] })]);
    });

    it('records one entry where the activation action wins and every changed field is listed', async () => {
      await service.update(LEAGUE_ID, TEAM_ID, { slug: 'fake-new', active: false }, CONTEXT);

      expect(recorded()).toEqual([
        expect.objectContaining({ action: 'team.deactivated', changedFields: ['slug', 'active'] }),
      ]);
    });

    it('writes and records nothing when no field changes', async () => {
      const result = await service.update(
        LEAGUE_ID,
        TEAM_ID,
        {
          name: 'Fake Lions',
          slug: 'fake-lions',
          colors: { primary: '#aabbcc', secondary: '#112233' },
          active: true,
        },
        CONTEXT,
      );

      expect(result).toEqual(buildRecord());
      expect(repository.update).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('writes with the stored id and records it', async () => {
      await service.update(LEAGUE_ID, TEAM_ID.toUpperCase(), { name: 'Fake Renamed' }, CONTEXT);

      expect(repository.update).toHaveBeenCalledWith(LEAGUE_ID, TEAM_ID, { name: 'Fake Renamed' }, FAKE_SESSION);
      expect(recorded()[0]?.entityId).toBe(TEAM_ID);
    });

    it('answers 404 TEAM_NOT_FOUND when the team is missing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, TEAM_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'TEAM_NOT_FOUND', status: 404 });
    });

    it('answers 404 TEAM_NOT_FOUND when the team disappears before the write', async () => {
      repository.update.mockResolvedValue(null);

      const error = await errorOf(service.update(LEAGUE_ID, TEAM_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'TEAM_NOT_FOUND', status: 404 });
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it.each([
      [['leagueId', 'name'], 'TEAM_NAME_TAKEN'],
      [['leagueId', 'slug'], 'TEAM_SLUG_TAKEN'],
    ])('answers 409 for a duplicate key on %j with %s', async (fields, code) => {
      repository.update.mockRejectedValue(new DuplicateKeyError(fields));

      const error = await errorOf(service.update(LEAGUE_ID, TEAM_ID, { name: 'Fake taken' }, CONTEXT));

      expect(error).toMatchObject({ code, status: 409 });
    });

    it('checks the league before reading the team', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.update(LEAGUE_ID, TEAM_ID, { name: 'Fake' }, CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND' });
      expect(repository.findById).not.toHaveBeenCalled();
    });
  });

  describe('lockActiveTeam', () => {
    it('locks an active team with the session and returns it', async () => {
      const locked = await service.lockActiveTeam(LEAGUE_ID, TEAM_ID, FAKE_SESSION);

      expect(repository.bumpRevision).toHaveBeenCalledWith(LEAGUE_ID, TEAM_ID, FAKE_SESSION);
      expect(locked).toMatchObject({ id: TEAM_ID, active: true });
    });

    it('answers 409 TEAM_INACTIVE for a deactivated team', async () => {
      repository.bumpRevision.mockResolvedValue(buildRecord({ active: false }));

      const error = await errorOf(service.lockActiveTeam(LEAGUE_ID, TEAM_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'TEAM_INACTIVE', status: 409 });
    });

    it('answers 404 TEAM_NOT_FOUND when the team is missing or of another league', async () => {
      repository.bumpRevision.mockResolvedValue(null);

      const error = await errorOf(service.lockActiveTeam(LEAGUE_ID, TEAM_ID, FAKE_SESSION));

      expect(error).toMatchObject({ code: 'TEAM_NOT_FOUND', status: 404 });
    });
  });

  describe('findByIds', () => {
    it('reads the teams of the league with the given ids', async () => {
      const found = await service.findByIds(LEAGUE_ID, [TEAM_ID]);

      expect(repository.findByIds).toHaveBeenCalledWith(LEAGUE_ID, [TEAM_ID]);
      expect(found).toEqual([buildRecord()]);
    });
  });
});
