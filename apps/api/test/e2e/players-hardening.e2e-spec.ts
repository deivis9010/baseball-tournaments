import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import request from 'supertest';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import { PlayersService } from '../../src/modules/players/players.service';
import type { PlayerRecord } from '../../src/modules/players/players.types';
import { Player } from '../../src/modules/players/schemas/player.schema';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildPlayerInput } from '../builders/player.builder';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';

const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };

/** Hostile and odd input against the players routes: names, searches, pages and revisions. */
describe('Players with odd input (e2e)', () => {
  let app: NestExpressApplication;
  let playerModel: Model<Player>;
  let auditLogModel: Model<AuditLog>;
  let players: PlayersService;
  let leagueId: string;
  let route: string;
  let token: string;

  function get(path: string): request.Test {
    return request(app.getHttpServer()).get(path).set('Authorization', `Bearer ${token}`);
  }

  function search(text: string): request.Test {
    return get(`${route}?q=${encodeURIComponent(text)}`);
  }

  function write(method: 'post' | 'patch', path: string, body: object): request.Test {
    return request(app.getHttpServer())[method](path).set('Authorization', `Bearer ${token}`).send(body);
  }

  async function create(firstName: string, lastName: string): Promise<PlayerRecord> {
    return players.create(leagueId, buildPlayerInput({ firstName, lastName }), SYSTEM_CONTEXT);
  }

  async function normalizedNameOf(id: string): Promise<unknown> {
    return (await playerModel.collection.findOne({ _id: new Types.ObjectId(id) }))?.normalizedName;
  }

  beforeAll(async () => {
    app = await createTestApp();
    playerModel = app.get<Model<Player>>(getModelToken(Player.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    players = app.get(PlayersService);
    // Transactions need the collections to exist.
    await Promise.all(
      [Player.name, Organization.name, Membership.name, User.name, AuditLog.name].map((name) =>
        app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );
    const organizations = app.get(OrganizationsService);
    leagueId = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    route = `/api/organizations/${leagueId}/players`;
    const board = await app.get(UsersRepository).create(buildUserInput());
    await organizations.addMembership(leagueId, { userId: board.id, role: LEAGUE_ROLES.BOARD }, SYSTEM_CONTEXT);
    ({ token } = await app.get(AccessTokenService).sign({ sub: board.id, tv: board.tokenVersion }));
  });

  beforeEach(async () => {
    await playerModel.deleteMany({});
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('names', () => {
    it('finds a name sent with separate accent marks (NFD) by its composed form, and the reverse', async () => {
      await write('post', route, { firstName: 'Jugado\u0301r', lastName: 'Separado' }).expect(201);
      await write('post', route, { firstName: 'Jugad\u00f3r', lastName: 'Compuesto' }).expect(201);

      const composed = await search('jugad\u00f3r');
      const separate = await search('jugado\u0301r');

      expect(composed.body).toMatchObject({ total: 2 });
      expect(separate.body).toMatchObject({ total: 2 });
    });

    it.each(['\u0301', '\u0001', '\u200b', '***', '\u0000'])(
      'stores and reads back the odd name %j without a server error',
      async (name) => {
        const created = await write('post', route, { firstName: name, lastName: name });
        const list = await get(route);

        expect(created.status).toBe(201);
        expect(list.status).toBe(200);
        expect(list.body).toMatchObject({ items: [created.body], total: 1 });
      },
    );

    it('never repeats a rejected name in the 400 body', async () => {
      const lastName = `Secreto${'x'.repeat(80)}`;

      const response = await write('post', route, { firstName: { Oculto: 'Oculto' }, lastName });

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      expect(response.text).not.toMatch(/Secreto|Oculto/);
    });
  });

  describe('search', () => {
    it.each(['q[]=x', 'q[$exists]=true', 'q[a][b]=x', '$where=1', 'leagueId=x', 'normalizedName=x'])(
      'answers 400 VALIDATION_FAILED for ?%s',
      async (query) => {
        const response = await get(`${route}?${query}`);

        expect(response.status).toBe(400);
        expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      },
    );

    it.each([
      ['a nested quantifier', '(a+)+$'.repeat(26)],
      ['as many words as fit', Array.from({ length: 80 }, (_, index) => String.fromCharCode(0x4e00 + index)).join(' ')],
    ])('answers soon for a pattern made to be slow: %s', async (_name, text) => {
      await create('a'.repeat(80), 'a'.repeat(80));
      const startedAt = performance.now();

      const response = await search(text);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ items: [], total: 0 });
      expect(performance.now() - startedAt).toBeLessThan(2000);
    });

    it('answers a page after the last one with no items and the real total', async () => {
      await create('Jugador', 'Prueba');

      const response = await get(`${route}?q=prueba&page=9`);

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual({ items: [], total: 1, page: 9, limit: 20 });
    });
  });

  describe('updates', () => {
    it.each([
      [{ firstName: 'Nuévo' }, 'nuevo prueba'],
      [{ lastName: 'Nuévo' }, 'jugador nuevo'],
    ])('rebuilds the search name from the full name when only %j is sent', async (change, expected) => {
      const { id } = await create('Jugador', 'Prueba');

      await write('patch', `${route}/${id}`, { revision: 1, ...change }).expect(200);

      expect(await normalizedNameOf(id)).toBe(expected);
    });

    it('answers 409 to an old revision even when the values sent are already the stored ones', async () => {
      const { id } = await create('Jugador', 'Prueba');
      await write('patch', `${route}/${id}`, { revision: 1, lastName: 'Cambiado' }).expect(200);

      const response = await write('patch', `${route}/${id}`, { revision: 1, lastName: 'Cambiado' });

      expect(response.status).toBe(409);
      expect(response.text).toBe(JSON.stringify({ code: 'PLAYER_REVISION_CONFLICT' }));
    });

    it('lets one of many simultaneous edits of different fields win, with one audit entry', async () => {
      const { id } = await create('Jugador', 'Prueba');
      const changes = [
        { firstName: 'A' },
        { lastName: 'B' },
        { bats: 'left' },
        { throws: 'left' },
        { bats: '' },
        { throws: 'switch' },
      ];

      const responses = await Promise.all(
        changes.map((change) => write('patch', `${route}/${id}`, { revision: 1, ...change })),
      );

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409, 409, 409, 409, 409]);
      const winner = responses.find(({ status }) => status === 200);
      expect((await get(`${route}/${id}`)).body).toStrictEqual(winner?.body);
      expect(await auditLogModel.countDocuments({ entityId: id, action: 'player.updated' }).exec()).toBe(1);
    });

    it('answers 400 to an invalid player id', async () => {
      const response = await write('patch', `${route}/not-an-id`, { revision: 1, lastName: 'Otro' });

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });
  });

  it('keeps the player out when its audit entry cannot be written', async () => {
    const failing: AuditContext = { actor: { type: 'user', id: 'not-an-object-id' } };

    await expect(players.create(leagueId, buildPlayerInput(), failing)).rejects.toBeDefined();

    expect(await playerModel.countDocuments().exec()).toBe(0);
  });
});
