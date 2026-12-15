import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { ORGANIZATION_STATUSES } from '@baseball-tournaments/contracts/core';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { AppError } from '../../../../src/common/errors/app-error';
import { Clock } from '../../../../src/common/time/clock';
import { ClockModule } from '../../../../src/common/time/clock.module';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { OrganizationsModule } from '../../../../src/core/organizations/organizations.module';
import { OrganizationsRepository } from '../../../../src/core/organizations/organizations.repository';
import { Organization } from '../../../../src/core/organizations/schemas/organization.schema';
import { LeagueContextService } from '../../../../src/modules/league/league-context.service';
import { LeagueModule } from '../../../../src/modules/league/league.module';
import { buildOrganizationInput } from '../../../builders/organization.builder';
import { FakeClock } from '../../../helpers/fake-clock';

/** Fake roles: the league context must not depend on the league's real roles. */
const FAKE_ROLES = { roles: ['roleA'], adminRoles: ['roleA'] };
const MISSING_ID = new Types.ObjectId().toHexString();

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('LeagueContextService (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let organizationModel: Model<Organization>;
  let organizations: OrganizationsRepository;
  let service: LeagueContextService;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, OrganizationsModule.forRoot(FAKE_ROLES), LeagueModule],
    })
      .overrideProvider(Clock)
      .useValue(new FakeClock())
      .compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    organizationModel = moduleRef.get<Model<Organization>>(getModelToken(Organization.name));
    organizations = moduleRef.get(OrganizationsRepository);
    service = moduleRef.get(LeagueContextService);
    // The collection exists before any transaction writes to it.
    await organizationModel.syncIndexes();
  });

  beforeEach(async () => {
    await organizationModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  it('resolves for an organization stored in the database', async () => {
    const created = await organizations.create(buildOrganizationInput());

    await expect(service.assertLeagueExists(created.id)).resolves.toBeUndefined();
  });

  it('resolves for an inactive organization', async () => {
    const created = await organizations.create(buildOrganizationInput());
    await organizationModel.updateOne({ _id: created.id }, { status: ORGANIZATION_STATUSES.INACTIVE }).exec();

    await expect(service.assertLeagueExists(created.id)).resolves.toBeUndefined();
  });

  it('answers 404 ORGANIZATION_NOT_FOUND for an id that is not stored', async () => {
    const error = await errorOf(service.assertLeagueExists(MISSING_ID));

    expect(error).toBeInstanceOf(AppError);
    expect(error).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
  });

  it('sees, with the session, an organization created earlier in the same uncommitted transaction', async () => {
    const outcome = await connection.transaction(async (session) => {
      const created = await organizations.create(buildOrganizationInput(), session);

      const withSession = await service.assertLeagueExists(created.id, session).then(
        () => 'resolved',
        (error: unknown) => error,
      );
      const withoutSession = await errorOf(service.assertLeagueExists(created.id));
      return { withSession, withoutSession };
    });

    expect(outcome.withSession).toBe('resolved');
    expect(outcome.withoutSession).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND', status: 404 });
  });
});
