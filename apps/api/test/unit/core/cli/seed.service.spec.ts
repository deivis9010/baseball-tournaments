import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { AppError } from '../../../../src/common/errors/app-error';
import { AuditLogService } from '../../../../src/core/audit-log/audit-log.service';
import { SeedService } from '../../../../src/core/cli/seed.service';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { OrganizationsService } from '../../../../src/core/organizations/organizations.service';
import type { OrganizationRecord } from '../../../../src/core/organizations/organizations.types';
import { PasswordHasher } from '../../../../src/core/users/password-hasher';
import { UsersRepository } from '../../../../src/core/users/users.repository';
import type { UserRecord } from '../../../../src/core/users/users.types';

const CREATED_AT = new Date('2026-01-15T10:00:00.000Z');
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const INPUT = { adminEmail: 'seed-admin@example.test', adminPassword: 'fake-seed-password-for-tests-1' };

function buildUser(overrides: Partial<UserRecord> = {}): UserRecord {
  return {
    id: '665f1c2e8a1b2c3d4e5f6a01',
    email: INPUT.adminEmail,
    status: 'active',
    platformRoles: ['superAdmin'],
    tokenVersion: 0,
    mustChangePassword: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function buildOrganization(): OrganizationRecord {
  return {
    id: '665f1c2e8a1b2c3d4e5f6a02',
    name: 'Organización de ejemplo',
    slug: 'ejemplo',
    status: 'active',
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

const notFound = (): AppError => new AppError('ORGANIZATION_NOT_FOUND', 404);
const slugTaken = (): AppError => new AppError('ORGANIZATION_SLUG_TAKEN', 409);

type UsersPort = Pick<UsersRepository, 'findByEmail' | 'create'>;
type OrganizationsPort = Pick<OrganizationsService, 'findBySlug' | 'createOrganization'>;

async function errorOf(operation: Promise<unknown>): Promise<unknown> {
  return operation.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('SeedService races', () => {
  let users: jest.Mocked<UsersPort>;
  let organizations: jest.Mocked<OrganizationsPort>;
  let service: SeedService;

  beforeEach(async () => {
    users = { findByEmail: jest.fn<UsersPort['findByEmail']>(), create: jest.fn<UsersPort['create']>() };
    organizations = {
      findBySlug: jest.fn<OrganizationsPort['findBySlug']>(),
      createOrganization: jest.fn<OrganizationsPort['createOrganization']>(),
    };
    const transactions: Pick<TransactionRunner, 'run'> = { run: (work) => work(FAKE_SESSION) };
    const moduleRef = await Test.createTestingModule({
      providers: [
        SeedService,
        { provide: UsersRepository, useValue: users },
        { provide: OrganizationsService, useValue: organizations },
        { provide: PasswordHasher, useValue: { hash: () => Promise.resolve('fake-hash') } },
        { provide: AuditLogService, useValue: { record: () => Promise.resolve() } },
        { provide: TransactionRunner, useValue: transactions },
      ],
    }).compile();
    service = moduleRef.get(SeedService);
    users.findByEmail.mockResolvedValue(buildUser());
  });

  it('reports the organization another seed created in between as existing', async () => {
    const organization = buildOrganization();
    organizations.findBySlug.mockRejectedValueOnce(notFound()).mockResolvedValueOnce(organization);
    organizations.createOrganization.mockRejectedValue(slugTaken());

    const result = await service.seed(INPUT);

    expect(result.organization).toEqual({ outcome: 'existing', id: organization.id });
  });

  it('rethrows the slug conflict when the organization is still not found afterwards', async () => {
    organizations.findBySlug.mockRejectedValue(notFound());
    const conflict = slugTaken();
    organizations.createOrganization.mockRejectedValue(conflict);

    const error = await errorOf(service.seed(INPUT));

    expect(error).toBe(conflict);
  });

  it('rethrows any other error of the organization creation', async () => {
    organizations.findBySlug.mockRejectedValue(notFound());
    const failure = new Error('fake failure');
    organizations.createOrganization.mockRejectedValue(failure);

    const error = await errorOf(service.seed(INPUT));

    expect(error).toBe(failure);
  });

  it('rethrows an unexpected error of the organization lookup', async () => {
    const failure = new Error('fake lookup failure');
    organizations.findBySlug.mockRejectedValue(failure);

    const error = await errorOf(service.seed(INPUT));

    expect(error).toBe(failure);
    expect(organizations.createOrganization).not.toHaveBeenCalled();
  });

  it('reports the admin another seed created in between as existing, without changing it', async () => {
    const raced = buildUser();
    users.findByEmail.mockReset();
    users.findByEmail.mockResolvedValueOnce(null).mockResolvedValueOnce(raced);
    users.create.mockRejectedValue(new DuplicateKeyError(['email']));
    organizations.findBySlug.mockResolvedValue(buildOrganization());

    const result = await service.seed(INPUT);

    expect(result.admin).toEqual({ outcome: 'existing', id: raced.id });
  });

  it('rethrows the duplicate key error when the admin is still not found afterwards', async () => {
    users.findByEmail.mockReset();
    users.findByEmail.mockResolvedValue(null);
    const duplicate = new DuplicateKeyError(['email']);
    users.create.mockRejectedValue(duplicate);

    const error = await errorOf(service.seed(INPUT));

    expect(error).toBe(duplicate);
  });
});
