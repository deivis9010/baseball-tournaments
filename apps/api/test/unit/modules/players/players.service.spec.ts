import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import type { Page, PageRequest } from '../../../../src/common/database/page';
import { AppError } from '../../../../src/common/errors/app-error';
import type { AuditContext } from '../../../../src/core/audit-log/audit-actor';
import { AuditLogService } from '../../../../src/core/audit-log/audit-log.service';
import type { AuditLogEntry, AuditLogRecord } from '../../../../src/core/audit-log/audit-log.types';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { BASEBALL_AUDIT_ACTIONS } from '../../../../src/modules/league/baseball-audit-actions';
import { LeagueContextService } from '../../../../src/modules/league/league-context.service';
import { PlayersRepository } from '../../../../src/modules/players/players.repository';
import { PlayersService } from '../../../../src/modules/players/players.service';
import type {
  CreatePlayerData,
  PlayerListFilter,
  PlayerRecord,
  UpdatePlayerData,
} from '../../../../src/modules/players/players.types';

const PLAYER_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a71';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID }, requestId: 'fake-request-1' };

type RepositoryPort = Pick<PlayersRepository, 'create' | 'findById' | 'findPage' | 'update'>;

function buildRecord(overrides: Partial<PlayerRecord> = {}): PlayerRecord {
  return {
    id: PLAYER_ID,
    leagueId: LEAGUE_ID,
    firstName: 'Jugador',
    lastName: 'Prueba',
    bats: 'right',
    revision: 4,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function fakeRepository(): jest.Mocked<RepositoryPort> {
  return {
    create: jest.fn((data: CreatePlayerData, _session?: ClientSession) =>
      Promise.resolve(buildRecord({ firstName: data.firstName, lastName: data.lastName, revision: 1 })),
    ),
    findById: jest.fn((_leagueId: string, _id: string, _session?: ClientSession) =>
      Promise.resolve<PlayerRecord | null>(buildRecord()),
    ),
    findPage: jest.fn((_leagueId: string, _filter: PlayerListFilter, _request: PageRequest) =>
      Promise.resolve<Page<PlayerRecord>>({ items: [], total: 0 }),
    ),
    update: jest.fn(
      (_leagueId: string, _id: string, revision: number, _patch: UpdatePlayerData, _session?: ClientSession) =>
        Promise.resolve<PlayerRecord | null>(buildRecord({ revision: revision + 1 })),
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

describe('PlayersService', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let leagueContext: jest.Mocked<Pick<LeagueContextService, 'assertLeagueExists'>>;
  let auditLog: jest.Mocked<Pick<AuditLogService, 'record'>>;
  let service: PlayersService;

  beforeEach(async () => {
    repository = fakeRepository();
    leagueContext = { assertLeagueExists: jest.fn(() => Promise.resolve()) };
    auditLog = {
      record: jest.fn((entry: AuditLogEntry) =>
        Promise.resolve({ ...entry, id: PLAYER_ID, at: CREATED_AT } as AuditLogRecord),
      ),
    };
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayersService,
        { provide: PlayersRepository, useValue: repository },
        { provide: LeagueContextService, useValue: leagueContext },
        { provide: AuditLogService, useValue: auditLog },
        { provide: TransactionRunner, useValue: transactions },
      ],
    }).compile();
    service = moduleRef.get(PlayersService);
  });

  describe('create', () => {
    it('checks the league inside the transaction, stores the search name and records only field names', async () => {
      const input = { firstName: 'Jugadór', lastName: 'Prueba  Uno', throws: 'left' } as const;

      await service.create(LEAGUE_ID, input, CONTEXT);

      expect(leagueContext.assertLeagueExists).toHaveBeenCalledWith(LEAGUE_ID, FAKE_SESSION);
      expect(repository.create).toHaveBeenCalledWith(
        { ...input, leagueId: LEAGUE_ID, normalizedName: 'jugador prueba uno' },
        FAKE_SESSION,
      );
      expect(auditLog.record).toHaveBeenCalledWith(
        {
          action: BASEBALL_AUDIT_ACTIONS.PLAYER_CREATED,
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'player',
          entityId: PLAYER_ID,
          changedFields: ['firstName', 'lastName', 'throws'],
        },
        FAKE_SESSION,
      );
    });

    it('answers 404 ORGANIZATION_NOT_FOUND and writes nothing when the league is missing', async () => {
      leagueContext.assertLeagueExists.mockRejectedValue(
        new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      const error = await errorOf(service.create(LEAGUE_ID, { firstName: 'Jugador', lastName: 'Prueba' }, CONTEXT));

      expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
      expect(repository.create).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });
  });

  describe('reads', () => {
    it('returns a page with the filter passed to the repository', async () => {
      repository.findPage.mockResolvedValue({ items: [buildRecord()], total: 3 });

      const result = await service.findPage(LEAGUE_ID, { search: 'prueba' }, { page: 2, limit: 1 });

      expect(repository.findPage).toHaveBeenCalledWith(LEAGUE_ID, { search: 'prueba' }, { page: 2, limit: 1 });
      expect(result).toEqual({ items: [buildRecord()], total: 3, page: 2, limit: 1 });
    });

    it('answers 404 PLAYER_NOT_FOUND when findById finds nothing', async () => {
      repository.findById.mockResolvedValue(null);

      expect(await errorOf(service.findById(LEAGUE_ID, PLAYER_ID))).toMatchObject({
        code: 'PLAYER_NOT_FOUND',
        status: 404,
      });
    });
  });

  describe('update', () => {
    it('writes only the changed fields with the new search name and records their names', async () => {
      const result = await service.update(
        LEAGUE_ID,
        PLAYER_ID,
        { revision: 4, changes: { firstName: 'Jugador', lastName: 'Cambiádo', bats: null, throws: null } },
        CONTEXT,
      );

      expect(repository.update).toHaveBeenCalledWith(
        LEAGUE_ID,
        PLAYER_ID,
        4,
        { lastName: 'Cambiádo', bats: null, normalizedName: 'jugador cambiado' },
        FAKE_SESSION,
      );
      expect(result.revision).toBe(5);
      expect(auditLog.record.mock.calls.map(([entry]) => entry)).toEqual([
        expect.objectContaining({ action: 'player.updated', changedFields: ['lastName', 'bats'] }),
      ]);
    });

    it('leaves the search name alone when no name changes', async () => {
      await service.update(LEAGUE_ID, PLAYER_ID, { revision: 4, changes: { throws: 'left' } }, CONTEXT);

      expect(repository.update).toHaveBeenCalledWith(LEAGUE_ID, PLAYER_ID, 4, { throws: 'left' }, FAKE_SESSION);
    });

    it('writes and records nothing when no field changes', async () => {
      const changes = { firstName: 'Jugador', bats: 'right', throws: null } as const;

      const result = await service.update(LEAGUE_ID, PLAYER_ID, { revision: 4, changes }, CONTEXT);

      expect(result).toEqual(buildRecord());
      expect(repository.update).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it.each([3, 5])('answers 409 PLAYER_REVISION_CONFLICT for the revision %i of a player at 4', async (revision) => {
      const error = await errorOf(
        service.update(LEAGUE_ID, PLAYER_ID, { revision, changes: { lastName: 'Otro' } }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'PLAYER_REVISION_CONFLICT', status: 409 });
      expect(repository.update).not.toHaveBeenCalled();
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 409 when the player changes between the read and the write', async () => {
      repository.update.mockResolvedValue(null);

      const error = await errorOf(
        service.update(LEAGUE_ID, PLAYER_ID, { revision: 4, changes: { lastName: 'Otro' } }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'PLAYER_REVISION_CONFLICT', status: 409 });
      expect(auditLog.record).not.toHaveBeenCalled();
    });

    it('answers 404 PLAYER_NOT_FOUND when the player is missing', async () => {
      repository.findById.mockResolvedValue(null);

      const error = await errorOf(
        service.update(LEAGUE_ID, PLAYER_ID, { revision: 4, changes: { lastName: 'Otro' } }, CONTEXT),
      );

      expect(error).toMatchObject({ code: 'PLAYER_NOT_FOUND', status: 404 });
    });
  });
});
