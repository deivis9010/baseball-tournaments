import { type GeoLocation, LEAGUE_ROLES, type VenueResponse } from '@baseball-tournaments/contracts/baseball';
import { MAX_PAGE_LIMIT, PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import request from 'supertest';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import type { UserRecord } from '../../src/core/users/users.types';
import { Venue } from '../../src/modules/venues/schemas/venue.schema';
import type { CreateVenueInput } from '../../src/modules/venues/venues.types';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildUserInput } from '../builders/user.builder';
import { buildVenueInput } from '../builders/venue.builder';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';

const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const INVALID_ID = 'fake-id';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function locationOf(value: unknown): GeoLocation | undefined {
  if (!isRecord(value) || typeof value.latitude !== 'number' || typeof value.longitude !== 'number') return undefined;
  return { latitude: value.latitude, longitude: value.longitude };
}

/** Narrows a response body to a venue, failing the test when it has another shape. */
function venueOf(body: unknown): VenueResponse {
  if (
    !isRecord(body) ||
    typeof body.id !== 'string' ||
    typeof body.leagueId !== 'string' ||
    typeof body.name !== 'string' ||
    typeof body.active !== 'boolean' ||
    typeof body.createdAt !== 'string' ||
    typeof body.updatedAt !== 'string'
  ) {
    throw new Error('expected a venue body');
  }
  const location = locationOf(body.location);
  return {
    id: body.id,
    leagueId: body.leagueId,
    name: body.name,
    ...(typeof body.address === 'string' ? { address: body.address } : {}),
    ...(location === undefined ? {} : { location }),
    active: body.active,
    createdAt: body.createdAt,
    updatedAt: body.updatedAt,
  };
}

function venuesOf(organizationId: string): string {
  return `/api/organizations/${organizationId}/venues`;
}

interface Client {
  get(path: string): request.Test;
  post(path: string): request.Test;
  patch(path: string): request.Test;
  delete(path: string): request.Test;
}

type Method = 'GET' | 'POST' | 'PATCH';

describe('Venues (e2e)', () => {
  let app: NestExpressApplication;
  let venueModel: Model<Venue>;
  let auditLogModel: Model<AuditLog>;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let organizationA: string;
  let organizationB: string;
  let route: string;
  let boardToken: string;
  let scorerToken: string;
  let outsiderToken: string;
  let superAdminToken: string;
  let boardOfBToken: string;

  function client(token: string): Client {
    const server = app.getHttpServer();
    const withToken = (test: request.Test): request.Test => test.set('Authorization', `Bearer ${token}`);
    return {
      get: (path) => withToken(request(server).get(path)),
      post: (path) => withToken(request(server).post(path)),
      patch: (path) => withToken(request(server).patch(path)),
      delete: (path) => withToken(request(server).delete(path)),
    };
  }

  function send(target: Client, method: Method, path: string, body: object = {}): request.Test {
    if (method === 'GET') return target.get(path);
    if (method === 'POST') return target.post(path).send(body);
    return target.patch(path).send(body);
  }

  function asBoard(): Client {
    return client(boardToken);
  }

  async function tokenFor(user: Pick<UserRecord, 'id' | 'tokenVersion'>): Promise<string> {
    const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
    return token;
  }

  async function memberWith(role: string, organizationId: string): Promise<string> {
    const user = await users.create(buildUserInput());
    await organizations.addMembership(organizationId, { userId: user.id, role }, SYSTEM_CONTEXT);
    return tokenFor(user);
  }

  async function createVenue(
    overrides: Partial<CreateVenueInput> = {},
    target = route,
    token = boardToken,
  ): Promise<VenueResponse> {
    const response = await client(token).post(target).send(buildVenueInput(overrides)).expect(201);
    return venueOf(response.body as unknown);
  }

  async function auditEntriesOf(entityId: string): Promise<Record<string, unknown>[]> {
    return auditLogModel.find({ entityId }).sort({ _id: 1 }).lean<Record<string, unknown>[]>().exec();
  }

  async function storedOf(id: string): Promise<Record<string, unknown> | null> {
    return venueModel.collection.findOne({ _id: new Types.ObjectId(id) });
  }

  beforeAll(async () => {
    app = await createTestApp();
    venueModel = app.get<Model<Venue>>(getModelToken(Venue.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    // The 409 tests need the unique indexes; transactions need the collections to exist.
    await Promise.all(
      [Venue.name, Organization.name, Membership.name, User.name, AuditLog.name].map((name) =>
        app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );

    organizationA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    organizationB = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    route = venuesOf(organizationA);
    boardToken = await memberWith(LEAGUE_ROLES.BOARD, organizationA);
    scorerToken = await memberWith(LEAGUE_ROLES.SCORER, organizationA);
    boardOfBToken = await memberWith(LEAGUE_ROLES.BOARD, organizationB);
    outsiderToken = await tokenFor(await users.create(buildUserInput()));
    superAdminToken = await tokenFor(
      await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] })),
    );
  });

  beforeEach(async () => {
    await venueModel.deleteMany({});
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('access control', () => {
    const routes = [
      ['GET', 'list'],
      ['GET', 'one'],
      ['POST', 'list'],
      ['PATCH', 'one'],
    ] as const;

    function targetOf(kind: 'list' | 'one'): string {
      return kind === 'list' ? route : `${route}/${MISSING_ID}`;
    }

    it.each(routes)('answers 401 UNAUTHENTICATED to %s %s without a token', async (method, kind) => {
      const server = request(app.getHttpServer());
      const target = targetOf(kind);
      const test =
        method === 'GET' ? server.get(target) : method === 'POST' ? server.post(target) : server.patch(target);

      const response = await test.send({ name: 'Fake venue' });

      expect(response.status).toBe(401);
      expect(response.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it.each(routes)(
      'answers 403 FORBIDDEN to %s %s for an account that is not a member of the organization',
      async (method, kind) => {
        const response = await send(client(outsiderToken), method, targetOf(kind), { name: 'Fake venue' });

        expect(response.status).toBe(403);
        expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
      },
    );

    it.each(['POST', 'PATCH'] as const)('answers 403 FORBIDDEN to %s by a scorer', async (method) => {
      const created = await createVenue({ name: 'Fake protected' });
      const target = method === 'POST' ? route : `${route}/${created.id}`;

      const response = await send(client(scorerToken), method, target, { name: 'Fake renamed' });

      expect(response.status).toBe(403);
      expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
      expect(await venueModel.countDocuments().exec()).toBe(1);
      expect(await venueModel.exists({ name: 'Fake protected' }).exec()).not.toBeNull();
    });

    it('lets a scorer read the list and one venue', async () => {
      const created = await createVenue();

      const list = await client(scorerToken).get(route);
      const one = await client(scorerToken).get(`${route}/${created.id}`);

      expect(list.body).toStrictEqual({ items: [created], total: 1, page: 1, limit: 20 });
      expect(one.body).toStrictEqual(created);
    });

    it.each(['GET', 'PATCH'] as const)(
      "answers 404 VENUE_NOT_FOUND to %s of another league's venue through this league's route",
      async (method) => {
        const ofB = await createVenue({}, venuesOf(organizationB), boardOfBToken);

        const response = await send(asBoard(), method, `${route}/${ofB.id}`, { name: 'Fake hijacked' });

        expect(response.status).toBe(404);
        expect(response.body).toStrictEqual({ code: 'VENUE_NOT_FOUND' });
        const stillThere = await client(boardOfBToken).get(`${venuesOf(organizationB)}/${ofB.id}`);
        expect(stillThere.body).toStrictEqual(ofB);
      },
    );

    it("never lists another league's venues", async () => {
      const ofA = await createVenue();
      await createVenue({}, venuesOf(organizationB), boardOfBToken);

      const response = await asBoard().get(route);

      expect(response.body).toStrictEqual({ items: [ofA], total: 1, page: 1, limit: 20 });
    });

    it.each(['POST', 'PATCH'] as const)(
      'answers 404 ORGANIZATION_NOT_FOUND to %s by a super admin under an organization that does not exist',
      async (method) => {
        const target = method === 'POST' ? venuesOf(MISSING_ID) : `${venuesOf(MISSING_ID)}/${MISSING_ID}`;

        const response = await send(client(superAdminToken), method, target, buildVenueInput());

        expect(response.status).toBe(404);
        expect(response.body).toStrictEqual({ code: 'ORGANIZATION_NOT_FOUND' });
        expect(await venueModel.countDocuments().exec()).toBe(0);
      },
    );

    it('lets a super admin write in an existing organization without a membership', async () => {
      const response = await client(superAdminToken).post(route).send(buildVenueInput());

      expect(response.status).toBe(201);
      expect(venueOf(response.body as unknown).leagueId).toBe(organizationA);
    });

    it('answers 400 VALIDATION_FAILED on organizationId for an invalid organization id', async () => {
      const response = await asBoard().get(venuesOf(INVALID_ID));

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'organizationId', constraints: ['isMongoId'] }],
      });
    });
  });

  describe('POST /api/organizations/:organizationId/venues', () => {
    it('answers 201 with only the public fields, active, and records venue.created without values', async () => {
      const response = await asBoard()
        .post(route)
        .send({ name: '  Fake Ballpark ', address: ' Fake street 1 ', location: { latitude: 0, longitude: 0 } });

      expect(response.status).toBe(201);
      const created = venueOf(response.body as unknown);
      expect(response.body).toStrictEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/) as unknown,
        leagueId: organizationA,
        name: 'Fake Ballpark',
        address: 'Fake street 1',
        location: { latitude: 0, longitude: 0 },
        active: true,
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
        updatedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      const entries = await auditEntriesOf(created.id);
      expect(entries).toEqual([
        expect.objectContaining({
          action: 'venue.created',
          entityType: 'venue',
          changedFields: ['name', 'address', 'location', 'active'],
        }),
      ]);
      expect(JSON.stringify(entries)).not.toContain('Fake Ballpark');
      expect(JSON.stringify(entries)).not.toContain('Fake street');
    });

    it('answers 201 without address or location for a name only and an empty address', async () => {
      const response = await asBoard().post(route).send({ name: 'Fake Field', address: '  ' });

      expect(response.status).toBe(201);
      expect(response.body).not.toHaveProperty('address');
      expect(response.body).not.toHaveProperty('location');
    });

    it.each([
      [{ name: '  ' }, 'name', 'isNotEmpty'],
      [{ name: 'x'.repeat(81) }, 'name', 'maxLength'],
      [{ name: 'Fake', address: 'x'.repeat(201) }, 'address', 'maxLength'],
      [{ name: 'Fake', location: { latitude: 91, longitude: 0 } }, 'location.latitude', 'max'],
      [{ name: 'Fake', location: { latitude: 0, longitude: -181 } }, 'location.longitude', 'min'],
      [
        { name: 'Fake', location: { latitude: 0, longitude: 0, altitude: 1 } },
        'location.altitude',
        'whitelistValidation',
      ],
      [{ name: 'Fake', active: false }, 'active', 'whitelistValidation'],
      [{ name: 'Fake', leagueId: MISSING_ID }, 'leagueId', 'whitelistValidation'],
    ])('answers 400 VALIDATION_FAILED for %j', async (sent, field, constraint) => {
      const response = await asBoard().post(route).send(sent);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field, constraints: [constraint] }],
      });
    });

    it.each([
      [{ latitude: 20 }, 'location.longitude'],
      [{ latitude: '20', longitude: 0 }, 'location.latitude'],
      [null, 'location'],
      ['20,-89', 'location'],
    ])('answers 400 VALIDATION_FAILED for the location %j', async (location, field) => {
      const response = await asBoard().post(route).send({ name: 'Fake', location });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [expect.objectContaining({ field }) as unknown],
      });
      expect(await venueModel.countDocuments().exec()).toBe(0);
    });

    it.each(['POST', 'PATCH'] as const)(
      'answers 400 VALIDATION_FAILED on both coordinates to %s with an empty location',
      async (method) => {
        const created = await createVenue();
        const target = method === 'POST' ? route : `${route}/${created.id}`;

        const response = await send(asBoard(), method, target, { name: 'Fake Empty Location', location: {} });

        expect(response.status).toBe(400);
        const { details } = expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
        expect(details).toEqual({
          fields: [
            expect.objectContaining({ field: 'location.latitude' }) as unknown,
            expect.objectContaining({ field: 'location.longitude' }) as unknown,
          ],
        });
        expect(await storedOf(created.id)).toHaveProperty('name', created.name);
      },
    );

    it('answers 400 VALIDATION_FAILED for a null address', async () => {
      const response = await asBoard().post(route).send({ name: 'Fake', address: null });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'address', constraints: expect.arrayContaining(['isString']) as unknown }],
      });
    });

    it('answers 409 VENUE_NAME_TAKEN for a name that differs only in case, without echoing it', async () => {
      await createVenue({ name: 'Parque Las Américas' });

      const response = await asBoard().post(route).send({ name: 'PARQUE LAS AMÉRICAS' });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'VENUE_NAME_TAKEN' });
      expect(response.text).not.toContain('AMÉRICAS');
    });

    it('answers 201 for a name that differs only by an accent', async () => {
      await createVenue({ name: 'Parque Las Américas' });

      const response = await asBoard().post(route).send({ name: 'Parque Las Americas' });

      expect(response.status).toBe(201);
    });

    it('answers 201 for the same name in another league', async () => {
      await createVenue({ name: 'Parque Las Américas' });

      const response = await client(boardOfBToken).post(venuesOf(organizationB)).send({ name: 'Parque Las Américas' });

      expect(response.status).toBe(201);
    });
  });

  describe('GET /api/organizations/:organizationId/venues', () => {
    it('answers 200 ordered by name ignoring case, with the default page and limit', async () => {
      const zeta = await createVenue({ name: 'Fake zeta' });
      const beta = await createVenue({ name: 'FAKE BETA' });
      const alfa = await createVenue({ name: 'fake alfa' });

      const response = await asBoard().get(route);

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual({ items: [alfa, beta, zeta], total: 3, page: 1, limit: 20 });
    });

    it('filters by active', async () => {
      const active = await createVenue({ name: 'Fake Active' });
      const inactive = await createVenue({ name: 'Fake Inactive' });
      await asBoard().patch(`${route}/${inactive.id}`).send({ active: false }).expect(200);

      const onlyActive = await asBoard().get(`${route}?active=true`);
      const onlyInactive = await asBoard().get(`${route}?active=false&page=1&limit=5`);

      expect(onlyActive.body).toStrictEqual({ items: [active], total: 1, page: 1, limit: 20 });
      expect(onlyInactive.body).toMatchObject({ total: 1, page: 1, limit: 5 });
    });

    it('answers 400 VALIDATION_FAILED for an active that is not a boolean', async () => {
      const response = await asBoard().get(`${route}?active=yes`);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'active', constraints: ['isBoolean'] }],
      });
    });

    it('answers 400 VALIDATION_FAILED for an operator injected in the active filter', async () => {
      await createVenue();

      const response = await asBoard().get(`${route}?active[$ne]=x`);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it('answers 400 VALIDATION_FAILED for a limit above the maximum', async () => {
      const response = await asBoard().get(`${route}?limit=${String(MAX_PAGE_LIMIT + 1)}`);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'limit', constraints: ['max'] }],
      });
    });
  });

  describe('GET /api/organizations/:organizationId/venues/:id', () => {
    it('answers 200 with the venue, also for an upper-case id', async () => {
      const created = await createVenue();

      const response = await asBoard().get(`${route}/${created.id}`);
      const upper = await asBoard().get(`${route}/${created.id.toUpperCase()}`);

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual(created);
      expect(upper.body).toStrictEqual(created);
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await asBoard().get(`${route}/${INVALID_ID}`);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it('answers 404 VENUE_NOT_FOUND for an id that does not exist', async () => {
      const response = await asBoard().get(`${route}/${MISSING_ID}`);

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'VENUE_NOT_FOUND' });
    });
  });

  describe('PATCH /api/organizations/:organizationId/venues/:id', () => {
    it('answers 200 with the changes and records venue.updated with field names only', async () => {
      const created = await createVenue();

      const response = await asBoard()
        .patch(`${route}/${created.id}`)
        .send({ name: 'Fake Renamed', location: { latitude: 1.5, longitude: -2.5 }, address: created.address });

      expect(response.status).toBe(200);
      expect(venueOf(response.body as unknown)).toMatchObject({
        id: created.id,
        name: 'Fake Renamed',
        address: created.address,
        location: { latitude: 1.5, longitude: -2.5 },
      });
      const entries = await auditEntriesOf(created.id);
      expect(entries[1]).toMatchObject({ action: 'venue.updated', changedFields: ['name', 'location'] });
      expect(JSON.stringify(entries)).not.toContain('Fake Renamed');
      // Only the names of the fields: no coordinate in any value (the dates are left out, they may hold "1.5").
      const values = entries.map(({ at: _at, createdAt: _created, updatedAt: _updated, ...rest }) => rest);
      expect(JSON.stringify(values)).not.toMatch(/latitude|longitude|1\.5|-2\.5/);
    });

    it('removes the location with null and the address with an empty string ($unset, no null stored)', async () => {
      const created = await createVenue();

      const response = await asBoard().patch(`${route}/${created.id}`).send({ location: null, address: '  ' });

      expect(response.status).toBe(200);
      expect(response.body).not.toHaveProperty('location');
      expect(response.body).not.toHaveProperty('address');
      const stored = await storedOf(created.id);
      expect(stored).not.toHaveProperty('location');
      expect(stored).not.toHaveProperty('address');
      const entries = await auditEntriesOf(created.id);
      expect(entries[1]).toMatchObject({ action: 'venue.updated', changedFields: ['address', 'location'] });
    });

    it('removes only the location with a body of location: null', async () => {
      const created = await createVenue();

      const response = await asBoard().patch(`${route}/${created.id}`).send({ location: null });

      expect(response.status).toBe(200);
      const stored = await storedOf(created.id);
      expect(stored).not.toHaveProperty('location');
      expect(stored).toHaveProperty('address', created.address);
      const entries = await auditEntriesOf(created.id);
      expect(entries[1]).toMatchObject({ action: 'venue.updated', changedFields: ['location'] });
    });

    it('answers 200 and records nothing for location: null on a venue without a location', async () => {
      const created = await createVenue({ location: undefined });

      const response = await asBoard().patch(`${route}/${created.id}`).send({ location: null });

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual(created);
      expect(await auditEntriesOf(created.id)).toHaveLength(1);
    });

    it('deactivates and reactivates a venue, recording each change', async () => {
      const created = await createVenue();

      const deactivated = await asBoard().patch(`${route}/${created.id}`).send({ active: false });
      const reactivated = await asBoard().patch(`${route}/${created.id}`).send({ active: true });

      expect(venueOf(deactivated.body as unknown).active).toBe(false);
      expect(venueOf(reactivated.body as unknown).active).toBe(true);
      const actions = (await auditEntriesOf(created.id)).map((entry) => [entry.action, entry.changedFields]);
      expect(actions).toEqual([
        ['venue.created', ['name', 'address', 'location', 'active']],
        ['venue.deactivated', ['active']],
        ['venue.activated', ['active']],
      ]);
    });

    it('records one deactivation entry listing every field when active and other fields change together', async () => {
      const created = await createVenue();

      await asBoard().patch(`${route}/${created.id}`).send({ name: 'Fake Both', active: false }).expect(200);

      const entries = await auditEntriesOf(created.id);
      expect(entries).toHaveLength(2);
      expect(entries[1]).toMatchObject({ action: 'venue.deactivated', changedFields: ['name', 'active'] });
    });

    it('answers 200 and records nothing when no field changes', async () => {
      const created = await createVenue();

      const response = await asBoard()
        .patch(`${route}/${created.id}`)
        .send({ active: true, location: created.location, name: created.name });

      expect(response.body).toStrictEqual(created);
      expect(await auditEntriesOf(created.id)).toHaveLength(1);
    });

    it('answers 400 VALIDATION_FAILED with atLeastOneField for an empty body', async () => {
      const created = await createVenue();

      const response = await asBoard().patch(`${route}/${created.id}`).send({});

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: ['name', 'address', 'location', 'active'].map((field) => ({
          field,
          constraints: ['atLeastOneField'],
        })),
      });
    });

    it.each([
      [{ active: null }, 'active'],
      [{ name: null }, 'name'],
      [{ address: null }, 'address'],
      [{ location: { latitude: 91, longitude: 0 } }, 'location.latitude'],
      [{ location: { longitude: 0 } }, 'location.latitude'],
      [{ location: { latitude: 0, longitude: '0' } }, 'location.longitude'],
      [{ location: { latitude: 0, longitude: 0, altitude: 1 } }, 'location.altitude'],
      [{ leagueId: MISSING_ID }, 'leagueId'],
    ])('answers 400 VALIDATION_FAILED for %j', async (sent, field) => {
      const created = await createVenue();

      const response = await asBoard().patch(`${route}/${created.id}`).send(sent);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [expect.objectContaining({ field }) as unknown],
      });
    });

    it('answers 400 VALIDATION_FAILED for an invalid id', async () => {
      const response = await asBoard().patch(`${route}/${INVALID_ID}`).send({ name: 'Fake' });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'id', constraints: ['isMongoId'] }],
      });
    });

    it('answers 404 VENUE_NOT_FOUND for an id that does not exist', async () => {
      const response = await asBoard().patch(`${route}/${MISSING_ID}`).send({ name: 'Fake' });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'VENUE_NOT_FOUND' });
    });

    it('answers 409 VENUE_NAME_TAKEN for a rename that differs only in case', async () => {
      await createVenue({ name: 'Parque Las Américas' });
      const other = await createVenue();

      const response = await asBoard().patch(`${route}/${other.id}`).send({ name: 'parque las américas' });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'VENUE_NAME_TAKEN' });
    });

    it('updates with an upper-case id and audits the stored lower-case id', async () => {
      const created = await createVenue();

      const response = await asBoard().patch(`${route}/${created.id.toUpperCase()}`).send({ active: false });

      expect(response.status).toBe(200);
      const actions = (await auditEntriesOf(created.id)).map((entry) => entry.action);
      expect(actions).toEqual(['venue.created', 'venue.deactivated']);
    });
  });

  describe('DELETE /api/organizations/:organizationId/venues/:id', () => {
    it('does not exist: it answers 404 ROUTE_NOT_FOUND like any unknown route and keeps the venue', async () => {
      const created = await createVenue();

      const response = await asBoard().delete(`${route}/${created.id}`);

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'ROUTE_NOT_FOUND' });
      expect(await storedOf(created.id)).not.toBeNull();
      expect(await auditEntriesOf(created.id)).toHaveLength(1);
    });
  });
});
