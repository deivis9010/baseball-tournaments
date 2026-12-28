import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ORGANIZATION_STATUSES } from '@baseball-tournaments/contracts/core';
import { Test } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { AppError } from '../../../../src/common/errors/app-error';
import { CORE_AUDIT_ACTIONS } from '../../../../src/core/audit-log/audit-actions';
import type { AuditContext } from '../../../../src/core/audit-log/audit-actor';
import { AuditLogService } from '../../../../src/core/audit-log/audit-log.service';
import type { AuditLogEntry, AuditLogRecord } from '../../../../src/core/audit-log/audit-log.types';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { MembershipsRepository } from '../../../../src/core/organizations/memberships.repository';
import { OrganizationRoles } from '../../../../src/core/organizations/organization-roles';
import { OrganizationsRepository } from '../../../../src/core/organizations/organizations.repository';
import { OrganizationsService } from '../../../../src/core/organizations/organizations.service';
import type {
  OrganizationRecord,
  UpdateOrganizationInput,
} from '../../../../src/core/organizations/organizations.types';
import { UsersRepository } from '../../../../src/core/users/users.repository';

const ORGANIZATION_ID = '665f1c2e8a1b2c3d4e5f6a70';
const ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a71';
const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID }, requestId: 'fake-request-1' };

type RepositoryPort = Pick<OrganizationsRepository, 'findById' | 'update'>;

function buildRecord(overrides: Partial<OrganizationRecord> = {}): OrganizationRecord {
  return {
    id: ORGANIZATION_ID,
    name: 'Fake League Norte',
    slug: 'fake-league-norte',
    status: ORGANIZATION_STATUSES.ACTIVE,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function fakeRepository(): jest.Mocked<RepositoryPort> {
  return {
    findById: jest.fn((_id: string, _session?: ClientSession) =>
      Promise.resolve<OrganizationRecord | null>(buildRecord()),
    ),
    update: jest.fn((_id: string, patch: UpdateOrganizationInput, _session?: ClientSession) =>
      Promise.resolve<OrganizationRecord | null>(buildRecord({ ...patch })),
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

describe('OrganizationsService.updateOrganization', () => {
  let repository: jest.Mocked<RepositoryPort>;
  let auditLog: jest.Mocked<Pick<AuditLogService, 'record'>>;
  let service: OrganizationsService;

  beforeEach(async () => {
    repository = fakeRepository();
    auditLog = {
      record: jest.fn((entry: AuditLogEntry) =>
        Promise.resolve({ ...entry, id: ORGANIZATION_ID, at: CREATED_AT } as AuditLogRecord),
      ),
    };
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        OrganizationsService,
        { provide: OrganizationsRepository, useValue: repository },
        { provide: MembershipsRepository, useValue: {} },
        { provide: UsersRepository, useValue: {} },
        { provide: OrganizationRoles, useValue: {} },
        { provide: AuditLogService, useValue: auditLog },
        { provide: TransactionRunner, useValue: transactions },
      ],
    }).compile();
    service = moduleRef.get(OrganizationsService);
  });

  it('reads and writes in the transaction and records organization.updated with the changed field names', async () => {
    const result = await service.updateOrganization(ORGANIZATION_ID, { name: 'Fake League Sur' }, CONTEXT);

    expect(repository.findById).toHaveBeenCalledWith(ORGANIZATION_ID, FAKE_SESSION);
    expect(repository.update).toHaveBeenCalledWith(ORGANIZATION_ID, { name: 'Fake League Sur' }, FAKE_SESSION);
    expect(result).toMatchObject({ name: 'Fake League Sur', slug: 'fake-league-norte' });
    expect(auditLog.record).toHaveBeenCalledTimes(1);
    expect(auditLog.record).toHaveBeenCalledWith(
      {
        action: CORE_AUDIT_ACTIONS.ORGANIZATION_UPDATED,
        actorType: 'user',
        actorId: ACTOR_ID,
        requestId: 'fake-request-1',
        organizationId: ORGANIZATION_ID,
        entityType: 'organization',
        entityId: ORGANIZATION_ID,
        changedFields: ['name'],
      },
      FAKE_SESSION,
    );
  });

  it('lists only the fields that really change, never their values', async () => {
    await service.updateOrganization(ORGANIZATION_ID, { name: 'Fake League Norte', slug: 'fake-league-sur' }, CONTEXT);

    expect(repository.update).toHaveBeenCalledWith(ORGANIZATION_ID, { slug: 'fake-league-sur' }, FAKE_SESSION);
    const [entry] = auditLog.record.mock.calls.map(([recorded]) => recorded);
    expect(entry?.changedFields).toEqual(['slug']);
    expect(JSON.stringify(entry)).not.toContain('fake-league-sur');
  });

  it('lists both fields in order when both change', async () => {
    await service.updateOrganization(ORGANIZATION_ID, { slug: 'fake-league-sur', name: 'Fake League Sur' }, CONTEXT);

    expect(auditLog.record.mock.calls[0]?.[0].changedFields).toEqual(['name', 'slug']);
  });

  it('returns the organization unchanged, writing and auditing nothing, when nothing changes', async () => {
    const current = buildRecord();

    const result = await service.updateOrganization(
      ORGANIZATION_ID,
      { name: ' Fake League Norte ', slug: 'Fake-League-Norte' },
      CONTEXT,
    );

    expect(result).toEqual(current);
    expect(repository.update).not.toHaveBeenCalled();
    expect(auditLog.record).not.toHaveBeenCalled();
  });

  it('answers 404 ORGANIZATION_NOT_FOUND and writes nothing when the organization is missing', async () => {
    repository.findById.mockResolvedValue(null);

    const error = await errorOf(service.updateOrganization(ORGANIZATION_ID, { name: 'Fake League Sur' }, CONTEXT));

    expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
    expect(repository.update).not.toHaveBeenCalled();
    expect(auditLog.record).not.toHaveBeenCalled();
  });

  it('answers 404 ORGANIZATION_NOT_FOUND and audits nothing when it disappears before the write', async () => {
    repository.update.mockResolvedValue(null);

    const error = await errorOf(service.updateOrganization(ORGANIZATION_ID, { name: 'Fake League Sur' }, CONTEXT));

    expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
    expect(auditLog.record).not.toHaveBeenCalled();
  });

  it('turns a duplicate slug into 409 ORGANIZATION_SLUG_TAKEN and audits nothing', async () => {
    repository.update.mockRejectedValue(new DuplicateKeyError(['slug']));

    const error = await errorOf(service.updateOrganization(ORGANIZATION_ID, { slug: 'fake-league-sur' }, CONTEXT));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'ORGANIZATION_SLUG_TAKEN', status: 409 });
    expect(auditLog.record).not.toHaveBeenCalled();
  });

  it('lets any other error propagate unchanged', async () => {
    const original = new Error('fake failure');
    repository.update.mockRejectedValue(original);

    expect(await errorOf(service.updateOrganization(ORGANIZATION_ID, { slug: 'fake-league-sur' }, CONTEXT))).toBe(
      original,
    );
  });
});
