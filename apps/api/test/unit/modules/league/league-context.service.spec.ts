import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ERROR_CODES } from '@baseball-tournaments/contracts/core';
import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import { AppError } from '../../../../src/common/errors/app-error';
import { OrganizationsService } from '../../../../src/core/organizations/organizations.service';
import type { OrganizationRecord } from '../../../../src/core/organizations/organizations.types';
import { LeagueContextService } from '../../../../src/modules/league/league-context.service';

const ORGANIZATION_ID = '665f1c2e8a1b2c3d4e5f6a70';
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;

type OrganizationsPort = Pick<OrganizationsService, 'findById'>;

function buildOrganization(): OrganizationRecord {
  return {
    id: ORGANIZATION_ID,
    name: 'Fake League',
    slug: 'fake-league',
    status: 'active',
    createdAt: new Date('2026-01-15T10:00:00.000Z'),
    updatedAt: new Date('2026-01-15T10:00:00.000Z'),
  };
}

/** The error `operation` rejected with, so its fields can be asserted. */
async function errorOf(operation: Promise<unknown>): Promise<unknown> {
  return operation.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('LeagueContextService', () => {
  let organizations: jest.Mocked<OrganizationsPort>;
  let service: LeagueContextService;

  beforeEach(async () => {
    organizations = {
      findById: jest.fn((_id: string, _session?: ClientSession) => Promise.resolve(buildOrganization())),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [LeagueContextService, { provide: OrganizationsService, useValue: organizations }],
    }).compile();
    service = moduleRef.get(LeagueContextService);
  });

  it('resolves when the organization exists', async () => {
    await expect(service.assertLeagueExists(ORGANIZATION_ID)).resolves.toBeUndefined();

    expect(organizations.findById).toHaveBeenCalledWith(ORGANIZATION_ID, undefined);
  });

  it('reads with the given session, so the check runs inside the transaction', async () => {
    await service.assertLeagueExists(ORGANIZATION_ID, FAKE_SESSION);

    expect(organizations.findById).toHaveBeenCalledWith(ORGANIZATION_ID, FAKE_SESSION);
  });

  it('answers 404 ORGANIZATION_NOT_FOUND when the organization is missing', async () => {
    organizations.findById.mockRejectedValue(new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND));

    const error = await errorOf(service.assertLeagueExists(ORGANIZATION_ID));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
  });

  it('finds the canonical id of an existing organization', async () => {
    await expect(service.findLeagueId(ORGANIZATION_ID.toUpperCase())).resolves.toBe(ORGANIZATION_ID);
  });

  it('answers null for a missing organization and passes on any other error', async () => {
    organizations.findById.mockRejectedValueOnce(
      new AppError(ERROR_CODES.ORGANIZATION_NOT_FOUND, HttpStatus.NOT_FOUND),
    );
    organizations.findById.mockRejectedValueOnce(new Error('fake outage'));

    await expect(service.findLeagueId(ORGANIZATION_ID)).resolves.toBeNull();
    await expect(service.findLeagueId(ORGANIZATION_ID)).rejects.toThrow('fake outage');
  });
});
