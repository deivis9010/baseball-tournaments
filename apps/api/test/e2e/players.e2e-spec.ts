import { LEAGUE_ROLES, type PlayerResponse } from '@baseball-tournaments/contracts/baseball';
import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { Connection, Model } from 'mongoose';
import request from 'supertest';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import type { UserRecord } from '../../src/core/users/users.types';
import type { CreatePlayerInput } from '../../src/modules/players/players.types';
import { Player } from '../../src/modules/players/schemas/player.schema';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildPlayerInput } from '../builders/player.builder';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';

const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const INVALID_ID = 'fake-id';
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };

type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';

function isPlayer(value: unknown): value is PlayerResponse {
  return (
    typeof value === 'object' &&
    value !== null &&
    'id' in value &&
    typeof value.id === 'string' &&
    'lastName' in value &&
    typeof value.lastName === 'string' &&
    'revision' in value &&
    typeof value.revision === 'number'
  );
}

/** Narrows a response body to a player, failing the test when it has another shape. */
function playerOf(body: unknown): PlayerResponse {
  if (!isPlayer(body)) throw new Error('expected a player body');
  return body;
}

function playersOf(organizationId: string): string {
  return `/api/organizations/${organizationId}/players`;
}

describe('Players (e2e)', () => {
  let app: NestExpressApplication;
  let playerModel: Model<Player>;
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

  /** Sends a request with a token (none when `null`). */
  function send(method: Method, path: string, body: object = {}, token: string | null = boardToken): request.Test {
    const server = request(app.getHttpServer());
    const test = {
      GET: () => server.get(path),
      POST: () => server.post(path).send(body),
      PATCH: () => server.patch(path).send(body),
      DELETE: () => server.delete(path),
    }[method]();
    return token === null ? test : test.set('Authorization', `Bearer ${token}`);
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

  async function createPlayer(
    overrides: Partial<CreatePlayerInput> = {},
    target = route,
    token = boardToken,
  ): Promise<PlayerResponse> {
    const response = await send('POST', target, buildPlayerInput(overrides), token).expect(201);
    return playerOf(response.body as unknown);
  }

  async function auditEntriesOf(entityId: string): Promise<Record<string, unknown>[]> {
    return auditLogModel.find({ entityId }).sort({ _id: 1 }).lean<Record<string, unknown>[]>().exec();
  }

  beforeAll(async () => {
    app = await createTestApp();
    playerModel = app.get<Model<Player>>(getModelToken(Player.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    // Transactions need the collections to exist.
    await Promise.all(
      [Player.name, Organization.name, Membership.name, User.name, AuditLog.name].map((name) =>
        app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );

    organizationA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    organizationB = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    route = playersOf(organizationA);
    boardToken = await memberWith(LEAGUE_ROLES.BOARD, organizationA);
    scorerToken = await memberWith(LEAGUE_ROLES.SCORER, organizationA);
    boardOfBToken = await memberWith(LEAGUE_ROLES.BOARD, organizationB);
    outsiderToken = await tokenFor(await users.create(buildUserInput()));
    superAdminToken = await tokenFor(
      await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] })),
    );
  });

  beforeEach(async () => {
    await playerModel.deleteMany({});
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('access control', () => {
    const routes = [
      ['GET', ''],
      ['GET', `/${MISSING_ID}`],
      ['POST', ''],
      ['PATCH', `/${MISSING_ID}`],
    ] as const;

    it.each(routes)('answers 401 UNAUTHENTICATED to %s players%s without a token', async (method, suffix) => {
      const response = await send(method, `${route}${suffix}`, {}, null);

      expect(response.status).toBe(401);
      expect(response.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it.each(routes)('answers 403 FORBIDDEN to %s players%s for a non-member', async (method, suffix) => {
      const response = await send(method, `${route}${suffix}`, buildPlayerInput(), outsiderToken);

      expect(response.status).toBe(403);
      expect(response.body).toStrictEqual({ code: 'FORBIDDEN' });
    });

    it('answers 403 FORBIDDEN to the writes of a scorer, who may read', async () => {
      const created = await createPlayer();

      const post = await send('POST', route, buildPlayerInput(), scorerToken);
      const patch = await send('PATCH', `${route}/${created.id}`, { revision: 1, lastName: 'Otro' }, scorerToken);
      const list = await send('GET', route, {}, scorerToken);
      const one = await send('GET', `${route}/${created.id}`, {}, scorerToken);

      expect(post.status).toBe(403);
      expect(patch.status).toBe(403);
      expect(list.body).toStrictEqual({ items: [created], total: 1, page: 1, limit: 20 });
      expect(one.body).toStrictEqual(created);
    });

    it.each(['GET', 'PATCH'] as const)(
      "answers 404 PLAYER_NOT_FOUND to %s of another league's player through this league's route",
      async (method) => {
        const ofB = await createPlayer({}, playersOf(organizationB), boardOfBToken);

        const response = await send(method, `${route}/${ofB.id}`, { revision: 1, lastName: 'Otro' });

        expect(response.status).toBe(404);
        expect(response.body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
        const still = await send('GET', `${playersOf(organizationB)}/${ofB.id}`, {}, boardOfBToken);
        expect(still.body).toStrictEqual(ofB);
      },
    );

    it("never lists or finds another league's players", async () => {
      await createPlayer({ lastName: 'Prueba' }, playersOf(organizationB), boardOfBToken);

      const list = await send('GET', route);
      const search = await send('GET', `${route}?q=prueba`);

      expect(list.body).toMatchObject({ items: [], total: 0 });
      expect(search.body).toMatchObject({ items: [], total: 0 });
    });

    it.each([
      ['POST', '', {}],
      ['PATCH', `/${MISSING_ID}`, { revision: 1 }],
    ] as const)(
      'answers 404 ORGANIZATION_NOT_FOUND to %s by a super admin under a missing organization',
      async (method, suffix, extra) => {
        const body = { ...buildPlayerInput(), ...extra };

        const response = await send(method, `${playersOf(MISSING_ID)}${suffix}`, body, superAdminToken);

        expect(response.status).toBe(404);
        expect(response.body).toStrictEqual({ code: 'ORGANIZATION_NOT_FOUND' });
        expect(await playerModel.countDocuments().exec()).toBe(0);
      },
    );
  });

  describe('POST /players', () => {
    it('answers 201 with only the public fields and records player.created without values', async () => {
      const response = await send('POST', route, {
        firstName: '  Jugador ',
        lastName: 'Prueba Uno',
        bats: 'switch',
        throws: '',
      });

      expect(response.status).toBe(201);
      expect(response.body).toStrictEqual({
        id: expect.stringMatching(/^[0-9a-f]{24}$/) as unknown,
        leagueId: organizationA,
        firstName: 'Jugador',
        lastName: 'Prueba Uno',
        bats: 'switch',
        revision: 1,
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
        updatedAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      const entries = await auditEntriesOf(playerOf(response.body as unknown).id);
      expect(entries).toEqual([
        expect.objectContaining({
          action: 'player.created',
          entityType: 'player',
          changedFields: ['firstName', 'lastName', 'bats'],
        }),
      ]);
      expect(JSON.stringify(entries)).not.toMatch(/Prueba|switch/i);
    });

    it('allows two players with the same name', async () => {
      const first = await createPlayer({ lastName: 'Prueba' });
      const second = await createPlayer({ lastName: 'Prueba' });

      expect(second.id).not.toBe(first.id);
    });

    it.each([
      [{ firstName: '  ' }, 'firstName', 'isNotEmpty'],
      [{ lastName: 'x'.repeat(81) }, 'lastName', 'maxLength'],
      [{ bats: 'both' }, 'bats', 'isIn'],
      [{ throws: null }, 'throws', 'isIn'],
      [{ normalizedName: 'x' }, 'normalizedName', 'whitelistValidation'],
      [{ revision: 9 }, 'revision', 'whitelistValidation'],
      [{ leagueId: MISSING_ID }, 'leagueId', 'whitelistValidation'],
    ])('answers 400 VALIDATION_FAILED for %j', async (override, field, constraint) => {
      const response = await send('POST', route, { ...buildPlayerInput(), ...override });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field, constraints: [constraint] }],
      });
      expect(await playerModel.countDocuments().exec()).toBe(0);
    });
  });

  describe('GET /players', () => {
    it('searches every word in any order, ignoring case and accents, and pages the result', async () => {
      const dos = await createPlayer({ firstName: 'Jugadór', lastName: 'Prueba Dos' });
      const uno = await createPlayer({ firstName: 'Jugador', lastName: 'Prueba Uno' });
      await createPlayer({ firstName: 'Fake', lastName: 'Player' });

      const both = await send('GET', `${route}?q=${encodeURIComponent('PRUEBA jugador')}`);
      const one = await send('GET', `${route}?q=${encodeURIComponent('unó jug')}`);
      const secondPage = await send('GET', `${route}?q=prueba&page=2&limit=1`);

      expect(both.body).toStrictEqual({ items: [dos, uno], total: 2, page: 1, limit: 20 });
      expect(one.body).toStrictEqual({ items: [uno], total: 1, page: 1, limit: 20 });
      expect(secondPage.body).toStrictEqual({ items: [uno], total: 2, page: 2, limit: 1 });
    });

    it.each(['.*', '(', '%00', '$', '%5C', '%F0%9F%98%80'])('answers 200 and matches nothing for q=%s', async (q) => {
      await createPlayer();

      const response = await send('GET', `${route}?q=${q}x`);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ items: [], total: 0 });
    });

    it.each(['q[$ne]=x', 'q[$regex]=.*', 'q=a&q=b', `q=${'x'.repeat(162)}`, 'limit=101'])(
      'answers 400 VALIDATION_FAILED for ?%s',
      async (query) => {
        const response = await send('GET', `${route}?${query}`);

        expect(response.status).toBe(400);
        expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      },
    );
  });

  describe('GET /players/:id', () => {
    it('answers 404 for a missing id and 400 for an invalid one', async () => {
      const missing = await send('GET', `${route}/${MISSING_ID}`);
      const invalid = await send('GET', `${route}/${INVALID_ID}`);

      expect(missing.status).toBe(404);
      expect(missing.body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
      expect(invalid.status).toBe(400);
    });
  });

  describe('PATCH /players/:id', () => {
    it('changes the fields, removes an emptied one, updates the search and records only field names', async () => {
      const created = await createPlayer({ lastName: 'Prueba' });

      const response = await send('PATCH', `${route}/${created.id}`, { revision: 1, lastName: 'Cambiado', bats: '' });

      expect(response.status).toBe(200);
      const updated = playerOf(response.body as unknown);
      expect(updated).toMatchObject({ id: created.id, lastName: 'Cambiado', throws: 'right', revision: 2 });
      expect(updated).not.toHaveProperty('bats');
      expect((await send('GET', `${route}?q=cambiado`)).body).toMatchObject({ total: 1 });
      expect((await send('GET', `${route}?q=prueba`)).body).toMatchObject({ total: 0 });
      const entries = await auditEntriesOf(created.id);
      expect(entries[1]).toMatchObject({ action: 'player.updated', changedFields: ['lastName', 'bats'] });
      expect(JSON.stringify(entries)).not.toContain('Cambiado');
    });

    it('answers 409 PLAYER_REVISION_CONFLICT to a second edit based on the same revision', async () => {
      const created = await createPlayer();
      await send('PATCH', `${route}/${created.id}`, { revision: 1, lastName: 'Primero' }).expect(200);

      const response = await send('PATCH', `${route}/${created.id}`, { revision: 1, lastName: 'Segundo' });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'PLAYER_REVISION_CONFLICT' });
      expect((await send('GET', `${route}/${created.id}`)).body).toMatchObject({ lastName: 'Primero', revision: 2 });
      expect(await auditEntriesOf(created.id)).toHaveLength(2);
    });

    it('lets only one of several simultaneous edits of the same revision win', async () => {
      const created = await createPlayer();

      const responses = await Promise.all(
        ['Uno', 'Dos', 'Tres'].map((lastName) => send('PATCH', `${route}/${created.id}`, { revision: 1, lastName })),
      );

      expect(responses.map((response) => response.status).sort()).toEqual([200, 409, 409]);
      expect((await send('GET', `${route}/${created.id}`)).body).toMatchObject({ revision: 2 });
    });

    it('answers 200 and keeps the revision when nothing changes', async () => {
      const created = await createPlayer();

      const response = await send('PATCH', `${route}/${created.id}`, { revision: 1, lastName: created.lastName });

      expect(response.body).toStrictEqual(created);
      expect(await auditEntriesOf(created.id)).toHaveLength(1);
    });

    it.each([
      [{ revision: 1 }, ['firstName', 'lastName', 'bats', 'throws']],
      [{ lastName: 'Otro' }, ['revision']],
      [{ revision: '1', lastName: 'Otro' }, ['revision']],
      [{ revision: { $gt: 0 }, lastName: 'Otro' }, ['revision']],
      [{ revision: 1, firstName: null }, ['firstName']],
      [{ revision: 1, bats: null }, ['bats']],
    ])('answers 400 VALIDATION_FAILED for %j', async (body, fields) => {
      const created = await createPlayer();

      const response = await send('PATCH', `${route}/${created.id}`, body);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: fields.map((field) => expect.objectContaining({ field }) as unknown),
      });
    });

    it('answers 404 PLAYER_NOT_FOUND for an id that does not exist', async () => {
      const response = await send('PATCH', `${route}/${MISSING_ID}`, { revision: 1, lastName: 'Otro' });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
    });
  });

  it('has no DELETE: it answers 404 ROUTE_NOT_FOUND and keeps the player', async () => {
    const created = await createPlayer();

    const response = await send('DELETE', `${route}/${created.id}`);

    expect(response.status).toBe(404);
    expect(response.body).toStrictEqual({ code: 'ROUTE_NOT_FOUND' });
    expect(await playerModel.countDocuments().exec()).toBe(1);
  });
});
