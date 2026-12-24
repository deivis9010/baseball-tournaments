// One app for the whole file: nestjs-pino keeps the first recording stream (see `auth-logs.e2e-spec.ts`),
// and these tests break pieces of the app on purpose (spies on the audit log).
import { Writable } from 'node:stream';
import { CURP_INPUT_MAX_LENGTH, CURP_NOTICE_VERSION, LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import { PARAMS_PROVIDER_TOKEN, type Params } from 'nestjs-pino';
import type { Options } from 'pino-http';
import request from 'supertest';
import { buildLoggerParams, MASKED_PATH_SEGMENT } from '../../src/common/logging/logger-params';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLogService } from '../../src/core/audit-log/audit-log.service';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import type { UserRecord } from '../../src/core/users/users.types';
import { PlayerIdentity } from '../../src/modules/players/identity/schemas/player-identity.schema';
import { PlayersService } from '../../src/modules/players/players.service';
import { Player } from '../../src/modules/players/schemas/player.schema';
import { buildSyntheticCurp } from '../builders/curp.builder';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildPlayerInput } from '../builders/player.builder';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';
import { UNTHROTTLED } from '../helpers/unthrottled';
import { expectErrorBody } from '../helpers/expect-error-body';

const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
const CURP = buildSyntheticCurp({ birthDate: '900615' });
const OTHER_CURP = buildSyntheticCurp({ birthDate: '910615' });
/** Every synthetic CURP of this file starts like this; no log, audit entry or error may hold it. */
const ANY_CURP = /XXXX\d{6}/i;

interface LogLine {
  readonly req?: { readonly url?: unknown };
  readonly res?: { readonly statusCode?: unknown };
  readonly route?: unknown;
  readonly path?: unknown;
}

function parsedLines(lines: readonly string[]): LogLine[] {
  return lines.map((line): LogLine => {
    const parsed: unknown = JSON.parse(line);
    return typeof parsed === 'object' && parsed !== null ? parsed : {};
  });
}

/** Lets pino-http write the log line of a response that supertest has already received. */
async function flushLogs(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

/** A valid-looking ObjectId, used as the start of a path segment that carries more after a `;`. */
function playerIdPlaceholder(): string {
  return MISSING_ID;
}

describe('Player identity, reveal and search by CURP (e2e)', () => {
  const lines: string[] = [];
  let app: NestExpressApplication;
  let identityModel: Model<PlayerIdentity>;
  let auditLogModel: Model<AuditLog>;
  let auditLog: AuditLogService;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let leagueA: string;
  let leagueB: string;
  let board: UserRecord;
  let boardOfB: UserRecord;
  let playerId: string;

  const revealOf = (id: string, leagueId = leagueA): string =>
    `/api/organizations/${leagueId}/players/${id}/identity/reveal`;
  const searchOf = (leagueId = leagueA): string => `/api/organizations/${leagueId}/players/search-by-curp`;

  async function send(
    method: 'get' | 'put' | 'post',
    path: string,
    payload?: object,
    user: UserRecord | null = board,
  ): Promise<request.Response> {
    const test = request(app.getHttpServer())[method](path);
    if (user !== null) {
      const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
      test.set('Authorization', `Bearer ${token}`);
    }
    return payload === undefined ? test : test.send(payload);
  }

  async function memberWith(role: string, organizationId: string): Promise<UserRecord> {
    const user = await users.create(buildUserInput());
    await organizations.addMembership(organizationId, { userId: user.id, role }, SYSTEM_CONTEXT);
    return user;
  }

  async function createPlayer(leagueId = leagueA): Promise<string> {
    return (await app.get(PlayersService).create(leagueId, buildPlayerInput(), SYSTEM_CONTEXT)).id;
  }

  async function saveCurp(id: string, curp: string, leagueId = leagueA, user = board): Promise<void> {
    const saved = await send(
      'put',
      `/api/organizations/${leagueId}/players/${id}/identity`,
      { curp, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true },
      user,
    );
    expect(saved.status).toBe(200);
  }

  async function auditOf(action: string): Promise<Record<string, unknown>[]> {
    return auditLogModel.find({ action }).sort({ _id: 1 }).lean<Record<string, unknown>[]>().exec();
  }

  beforeAll(async () => {
    const { pinoHttp } = buildLoggerParams({ logLevel: 'trace', nodeEnv: 'test' });
    if (pinoHttp === undefined || Array.isArray(pinoHttp) || !('level' in pinoHttp)) {
      throw new Error('expected pino-http options');
    }
    const stream = new Writable({
      write(chunk: Buffer, _encoding, callback): void {
        lines.push(chunk.toString());
        callback();
      },
    });
    const options: Options = pinoHttp;
    const params: Params = { pinoHttp: [options, stream] };
    app = await createTestApp({
      config: { rateLimit: { ttlMs: 60_000, limit: 10_000 } },
      providers: [{ provide: PARAMS_PROVIDER_TOKEN, useValue: params }, UNTHROTTLED],
    });
    identityModel = app.get<Model<PlayerIdentity>>(getModelToken(PlayerIdentity.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    auditLog = app.get(AuditLogService);
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    await Promise.all(
      [Player.name, PlayerIdentity.name, Organization.name, Membership.name, User.name, AuditLog.name].map((name) =>
        app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );
    leagueA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    leagueB = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    board = await memberWith(LEAGUE_ROLES.BOARD, leagueA);
    boardOfB = await memberWith(LEAGUE_ROLES.BOARD, leagueB);
  });

  beforeEach(async () => {
    await identityModel.deleteMany({});
    playerId = await createPlayer();
    await auditLogModel.collection.deleteMany({});
    lines.length = 0;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('reveal', () => {
    it('answers the full CURP, never cached, and records one entry without it', async () => {
      await saveCurp(playerId, CURP.toLowerCase());
      await auditLogModel.collection.deleteMany({});

      const response = await send('post', revealOf(playerId));

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual({ curp: CURP });
      expect(response.headers['cache-control']).toBe('no-store');
      const entries = await auditLogModel.find().lean<Record<string, unknown>[]>().exec();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        action: 'playerIdentity.revealed',
        actorType: 'user',
        actorId: new Types.ObjectId(board.id),
        organizationId: new Types.ObjectId(leagueA),
        entityType: 'playerIdentity',
        entityId: new Types.ObjectId(playerId),
      });
      expect(JSON.stringify(entries)).not.toMatch(ANY_CURP);
    });

    it('records one entry for each reveal', async () => {
      await saveCurp(playerId, CURP);

      await send('post', revealOf(playerId));
      await send('post', revealOf(playerId));

      expect(await auditOf('playerIdentity.revealed')).toHaveLength(2);
    });

    it('answers 404 PLAYER_CURP_NOT_SET for a player without a CURP, and records nothing', async () => {
      const response = await send('post', revealOf(playerId));

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'PLAYER_CURP_NOT_SET' });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(await auditOf('playerIdentity.revealed')).toEqual([]);
    });

    it('answers 404 PLAYER_NOT_FOUND for a player of another league or a missing one', async () => {
      await saveCurp(playerId, CURP);

      const responses = [
        await send('post', revealOf(playerId, leagueB), undefined, boardOfB),
        await send('post', revealOf(MISSING_ID)),
      ];

      expect(responses.map(({ status }) => status)).toEqual([404, 404]);
      for (const { body, text, headers } of responses) {
        expect(body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
        expect(headers['cache-control']).toBe('no-store');
        expect(text).not.toMatch(ANY_CURP);
      }
      expect(await auditOf('playerIdentity.revealed')).toEqual([]);
    });

    it('answers 400 VALIDATION_FAILED for an id that is not an ObjectId, never cached', async () => {
      const response = await send('post', revealOf('not-an-id'));

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'id', constraints: ['isMongoId'] }],
      });
      expect(response.headers['cache-control']).toBe('no-store');
    });

    it('returns no CURP when the audit entry cannot be written', async () => {
      await saveCurp(playerId, CURP);
      jest.spyOn(auditLog, 'record').mockRejectedValueOnce(new Error('fake audit outage'));

      const response = await send('post', revealOf(playerId));

      expect(response.status).toBe(500);
      expect(response.body).toStrictEqual({ code: 'INTERNAL_ERROR' });
      expect(response.text).not.toMatch(ANY_CURP);
      expect(response.headers['cache-control']).toBe('no-store');
    });

    it('answers a generic 500 and records nothing when the stored CURP does not decrypt', async () => {
      await saveCurp(playerId, CURP);
      await identityModel.collection.updateMany({}, { $set: { curpEncrypted: 'broken' } });

      const response = await send('post', revealOf(playerId));

      expect(response.status).toBe(500);
      expect(response.body).toMatchObject({ code: 'INTERNAL_ERROR' });
      expect(response.text).not.toMatch(ANY_CURP);
      expect(await auditOf('playerIdentity.revealed')).toEqual([]);
    });
  });

  describe('search by CURP', () => {
    it('finds the player by a CURP typed in lowercase with spaces, with the shape of the list item', async () => {
      await saveCurp(playerId, CURP);
      const expected = (await send('get', `/api/organizations/${leagueA}/players/${playerId}`)).body as unknown;
      await auditLogModel.collection.deleteMany({});

      const response = await send('post', searchOf(), { curp: `  ${CURP.toLowerCase()} ` });

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual(expected);
      expect(response.headers['cache-control']).toBe('no-store');
      const entries = await auditLogModel.find().lean<Record<string, unknown>[]>().exec();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        action: 'player.searchedByCurp',
        actorId: new Types.ObjectId(board.id),
        organizationId: new Types.ObjectId(leagueA),
        entityType: 'player',
        entityId: new Types.ObjectId(playerId),
        reason: 'found',
      });
      const stored = await identityModel.collection.findOne({});
      expect(JSON.stringify(entries)).not.toMatch(ANY_CURP);
      expect(JSON.stringify(entries)).not.toContain(String(stored?.curpHash));
    });

    it('answers 404 PLAYER_NOT_FOUND and records notFound when nobody has the CURP', async () => {
      await saveCurp(playerId, CURP);
      await auditLogModel.collection.deleteMany({});

      const response = await send('post', searchOf(), { curp: OTHER_CURP });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
      expect(response.headers['cache-control']).toBe('no-store');
      const entries = await auditLogModel.find().lean<Record<string, unknown>[]>().exec();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({ action: 'player.searchedByCurp', reason: 'notFound' });
      expect(entries[0]).not.toHaveProperty('entityId');
      expect(JSON.stringify(entries)).not.toMatch(ANY_CURP);
    });

    it('does not find a player of another league with the same CURP', async () => {
      await saveCurp(await createPlayer(leagueB), CURP, leagueB, boardOfB);

      const response = await send('post', searchOf(), { curp: CURP });

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
    });

    it.each([
      ['a wrong check digit', `${CURP.slice(0, 17)}X`],
      ['a short text', CURP.slice(0, 10)],
      ['an empty text', ''],
    ])('rejects %s as PLAYER_CURP_INVALID, never cached, and records nothing', async (_label, curp) => {
      const response = await send('post', searchOf(), { curp });

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'PLAYER_CURP_INVALID' });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(await auditOf('player.searchedByCurp')).toEqual([]);
    });

    it('rejects a text longer than CURP_INPUT_MAX_LENGTH as VALIDATION_FAILED, and records nothing', async () => {
      const response = await send('post', searchOf(), { curp: CURP.repeat(4000) });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'curp', constraints: ['maxLength'] }],
      });
      expect(response.text).not.toMatch(ANY_CURP);
      expect(await auditOf('player.searchedByCurp')).toEqual([]);
    });

    it('finds a CURP with outer spaces up to CURP_INPUT_MAX_LENGTH', async () => {
      await saveCurp(playerId, CURP);

      const response = await send('post', searchOf(), { curp: ` ${CURP}`.padEnd(CURP_INPUT_MAX_LENGTH, ' ') });

      expect(response.status).toBe(200);
    });

    it.each([123456789, null, undefined])('rejects the non-text %j as VALIDATION_FAILED', async (curp) => {
      const response = await send('post', searchOf(), { curp });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toMatchObject({
        fields: [{ field: 'curp' }],
      });
    });

    it('returns no player when the audit entry cannot be written', async () => {
      await saveCurp(playerId, CURP);
      jest.spyOn(auditLog, 'record').mockRejectedValueOnce(new Error('fake audit outage'));

      const response = await send('post', searchOf(), { curp: CURP });

      expect(response.status).toBe(500);
      expect(response.body).toStrictEqual({ code: 'INTERNAL_ERROR' });
      expect(response.headers['cache-control']).toBe('no-store');
    });

    it('answers a super admin PLAYER_NOT_FOUND under an organization that does not exist, like the other reads', async () => {
      const superAdmin = await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] }));
      await saveCurp(playerId, CURP);
      await auditLogModel.collection.deleteMany({});

      const found = await send('post', searchOf(), { curp: CURP }, superAdmin);
      const responses = [
        await send('post', searchOf(MISSING_ID), { curp: CURP }, superAdmin),
        await send('post', revealOf(playerId, MISSING_ID), undefined, superAdmin),
        await send('get', `/api/organizations/${MISSING_ID}/players/${playerId}/identity`, undefined, superAdmin),
        await send('get', `/api/organizations/${MISSING_ID}/players/${playerId}`, undefined, superAdmin),
      ];

      expect(found.status).toBe(200);
      expect(responses.map(({ status }) => status)).toEqual([404, 404, 404, 404]);
      for (const { body } of responses) expect(body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
      expect(await auditOf('player.searchedByCurp')).toHaveLength(1);
    });
  });

  describe('access', () => {
    it('answers 401 without a session on both routes', async () => {
      const reveal = await send('post', revealOf(playerId), undefined, null);
      const search = await send('post', searchOf(), { curp: CURP }, null);

      expect([reveal.status, search.status]).toEqual([401, 401]);
    });

    it.each([LEAGUE_ROLES.SCORER, LEAGUE_ROLES.MANAGER])(
      'answers 403 to a %s on both routes and records nothing',
      async (role) => {
        const member = await memberWith(role, leagueA);
        await saveCurp(playerId, CURP);
        await auditLogModel.collection.deleteMany({});

        const reveal = await send('post', revealOf(playerId), undefined, member);
        const search = await send('post', searchOf(), { curp: CURP }, member);

        expect([reveal.status, search.status]).toEqual([403, 403]);
        expect(reveal.text).not.toMatch(ANY_CURP);
        expect(await auditLogModel.countDocuments().exec()).toBe(0);
      },
    );

    it('answers 403 to an account of no organization and to the board of another league', async () => {
      const stranger = await users.create(buildUserInput());

      const statuses = [
        await send('post', revealOf(playerId), undefined, stranger),
        await send('post', searchOf(), { curp: CURP }, stranger),
        await send('post', revealOf(playerId), undefined, boardOfB),
        await send('post', searchOf(), { curp: CURP }, boardOfB),
      ].map(({ status }) => status);

      expect(statuses).toEqual([403, 403, 403, 403]);
    });
  });

  describe('no CURP in a URL or a log', () => {
    it('registers the search as a POST of a literal path, and no route with a CURP in it', () => {
      const instance: unknown = app.getHttpAdapter().getInstance();
      const stack = (instance as { router?: { stack?: unknown[] } }).router?.stack ?? [];
      const routes = stack.flatMap((layer) => {
        const route = (layer as { route?: { path?: unknown; methods?: Record<string, boolean> } }).route;
        return route === undefined ? [] : [{ path: String(route.path), methods: Object.keys(route.methods ?? {}) }];
      });

      const search = routes.filter(({ path }) => path.endsWith('/search-by-curp'));
      expect(search).toEqual([
        { path: '/api/organizations/:organizationId/players/search-by-curp', methods: ['post'] },
      ]);
      expect(routes.filter(({ path }) => /curp/i.test(path.replace('/search-by-curp', '')))).toEqual([]);
    });

    it('reaches the search, not the player list or creation, through its literal path', async () => {
      await saveCurp(playerId, CURP);

      const response = await send('post', searchOf(), { curp: CURP });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id: playerId });
    });

    it('logs the route template and masks a CURP typed in the path, on a 400 and on a 404', async () => {
      await saveCurp(playerId, CURP);
      lines.length = 0;

      const responses = [
        await send('post', revealOf(CURP)),
        await send('get', `/api/organizations/${leagueA}/players/${CURP.toLowerCase()}/identity`),
        await send('get', `/api/organizations/${leagueA}/curp/${CURP}`),
        await send('get', `/api/${CURP}?curp=${CURP}`),
        await send('post', searchOf(), { curp: CURP }),
        await send('post', revealOf(playerId)),
      ];
      // Outside `/api`: rejected before the request logger, logged by the filter at debug.
      const outside = await request(app.getHttpServer()).get(`/${CURP}`);
      await flushLogs();

      expect(responses.map(({ status }) => status)).toEqual([400, 400, 404, 404, 200, 200]);
      expect(outside.status).toBe(404);
      const output = lines.join('\n');
      expect(output).not.toMatch(ANY_CURP);
      const logged = parsedLines(lines);
      const completed = logged.filter((line) => line.res !== undefined);
      expect(completed.map((line) => line.req?.url)).toEqual(
        expect.arrayContaining([
          `/api/organizations/${leagueA}/players/${MASKED_PATH_SEGMENT}/identity/reveal`,
          `/api/organizations/${leagueA}/players/${MASKED_PATH_SEGMENT}/identity`,
          `/api/organizations/${leagueA}/curp/${MASKED_PATH_SEGMENT}`,
          `/api/${MASKED_PATH_SEGMENT}`,
          `/api/organizations/${leagueA}/players/search-by-curp`,
        ]),
      );
      expect(completed.map((line) => line.route)).toEqual(
        expect.arrayContaining([
          '/api/organizations/:organizationId/players/:id/identity/reveal',
          '/api/organizations/:organizationId/players/search-by-curp',
        ]),
      );
      expect(logged.some((line) => line.path === `/${MASKED_PATH_SEGMENT}`)).toBe(true);
    });
  });
  describe('attacks on the logs, the audit and the input', () => {
    /** The part of the synthetic CURP after the initials: still there when the first letter is encoded. */
    const CURP_TAIL = CURP.slice(4);

    function expectNoCurpIn(output: string): void {
      expect(output).not.toMatch(ANY_CURP);
      expect(output).not.toContain(CURP_TAIL);
    }

    it('logs no CURP for any outcome of the reveal and the search, 500s included', async () => {
      await saveCurp(playerId, CURP);
      const withoutCurp = await createPlayer();
      lines.length = 0;

      jest.spyOn(auditLog, 'record').mockRejectedValueOnce(new Error('fake audit outage'));
      const revealAuditDown = await send('post', revealOf(playerId));
      jest.spyOn(auditLog, 'record').mockRejectedValueOnce(new Error('fake audit outage'));
      const searchAuditDown = await send('post', searchOf(), { curp: CURP });
      const responses = [
        await send('post', revealOf(playerId)),
        await send('post', revealOf(withoutCurp)),
        await send('post', searchOf(), { curp: CURP }),
        await send('post', searchOf(), { curp: OTHER_CURP }),
        await send('post', searchOf(), { curp: `${CURP.slice(0, 17)}X` }),
        await send('post', searchOf(), { curp: [CURP] }),
      ];
      await identityModel.collection.updateMany({}, { $set: { curpEncrypted: 'broken' } });
      const decryptBroken = await send('post', revealOf(playerId));
      await flushLogs();

      expect([revealAuditDown.status, searchAuditDown.status, decryptBroken.status]).toEqual([500, 500, 500]);
      expect(responses.map(({ status }) => status)).toEqual([200, 404, 200, 404, 400, 400]);
      for (const response of [revealAuditDown, searchAuditDown, decryptBroken]) {
        expectNoCurpIn(response.text);
      }
      expectNoCurpIn(lines.join('\n'));
      const completed = parsedLines(lines).filter((line) => line.res !== undefined);
      expect(completed.length).toBeGreaterThanOrEqual(9);
      for (const line of completed) {
        expect(line.route).toEqual(
          expect.stringMatching(
            /^\/api\/organizations\/:organizationId\/players\/(?::id\/identity\/reveal|search-by-curp)$/,
          ),
        );
      }
    });

    it('keeps the route template on a 403 response line and logs no CURP of the body', async () => {
      const scorer = await memberWith(LEAGUE_ROLES.SCORER, leagueA);
      lines.length = 0;

      const response = await send('post', searchOf(), { curp: CURP }, scorer);
      await flushLogs();

      expect(response.status).toBe(403);
      const completed = parsedLines(lines).filter((line) => line.res !== undefined);
      expect(completed.map((line) => line.route)).toEqual([
        '/api/organizations/:organizationId/players/search-by-curp',
      ]);
      expectNoCurpIn(lines.join('\n'));
    });

    it.each([
      ['an encoded first letter', `%58${CURP.slice(1)}`],
      ['a doubly encoded first letter', `%2558${CURP.slice(1)}`],
      ['a matrix parameter', `${playerIdPlaceholder()};curp=${CURP}`],
      ['a lowercase CURP', CURP.toLowerCase()],
    ])('masks a CURP typed in the player segment as %s', async (_label, segment) => {
      lines.length = 0;

      const responses = [
        await send('post', revealOf(segment)),
        await send('get', `/api/organizations/${leagueA}/players/${segment}/identity/`),
        await send('get', `/api/organizations/${leagueA}/nowhere/${segment}`),
      ];
      await flushLogs();

      expect(responses.map(({ status }) => status)).toEqual([400, 400, 404]);
      for (const { text } of responses) expectNoCurpIn(text);
      expectNoCurpIn(lines.join('\n'));
      const urls = parsedLines(lines)
        .filter((line) => line.res !== undefined)
        .map((line) => line.req?.url);
      expect(urls).toEqual([
        `/api/organizations/${leagueA}/players/${MASKED_PATH_SEGMENT}/identity/reveal`,
        `/api/organizations/${leagueA}/players/${MASKED_PATH_SEGMENT}/identity/`,
        `/api/organizations/${leagueA}/nowhere/${MASKED_PATH_SEGMENT}`,
      ]);
    });

    it('binds GET, PUT, replace, reveal and search to the stored ids when the route writes them in uppercase', async () => {
      const upperIdentity = `/api/organizations/${leagueA.toUpperCase()}/players/${playerId.toUpperCase()}/identity`;
      const body = (curp: string, replace = false) => ({
        curp,
        noticeVersion: CURP_NOTICE_VERSION,
        noticeAccepted: true,
        ...(replace ? { replace } : {}),
      });

      const first = await send('put', upperIdentity, body(OTHER_CURP));
      const again = await send('put', upperIdentity, body(OTHER_CURP));
      const replaced = await send('put', upperIdentity, body(CURP, true));
      const shown = await send('get', upperIdentity);
      const revealed = await send('post', revealOf(playerId));
      const found = await send('post', searchOf(leagueA.toUpperCase()), { curp: CURP });
      const taken = await send(
        'put',
        `/api/organizations/${leagueA.toUpperCase()}/players/${(await createPlayer()).toUpperCase()}/identity`,
        body(CURP),
      );

      expect([first.status, again.status, replaced.status, shown.status, revealed.status, found.status]).toEqual([
        200, 409, 200, 200, 200, 200,
      ]);
      expect(again.body).toStrictEqual({ code: 'PLAYER_CURP_ALREADY_SET' });
      expect(revealed.body).toStrictEqual({ curp: CURP });
      expect(found.body).toMatchObject({ id: playerId });
      expect(taken.status).toBe(409);
      expect(taken.body).toStrictEqual({ code: 'PLAYER_CURP_TAKEN' });
      const entries = await auditLogModel.collection
        .find({ action: { $in: ['playerIdentity.set', 'playerIdentity.replaced', 'playerIdentity.revealed'] } })
        .toArray();
      expect(entries).toHaveLength(3);
      for (const entry of entries) {
        expect(entry).toMatchObject({
          organizationId: new Types.ObjectId(leagueA),
          entityId: new Types.ObjectId(playerId),
        });
      }
    });

    it('answers a player and the memberships of a league with lowercase ids when the route writes them in uppercase', async () => {
      const superAdmin = await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] }));

      const player = await send('get', `/api/organizations/${leagueA.toUpperCase()}/players/${playerId.toUpperCase()}`);
      const memberships = await send(
        'get',
        `/api/organizations/${leagueA.toUpperCase()}/memberships`,
        undefined,
        superAdmin,
      );

      expect([player.status, memberships.status]).toEqual([200, 200]);
      expect(player.body).toMatchObject({ id: playerId });
      expect(JSON.stringify(memberships.body)).not.toContain(leagueA.toUpperCase());
    });

    it('marks unmatched routes, inside and outside /api, as no-store, but leaves successful answers alone', async () => {
      const inside = await send('get', `/api/organizations/${leagueA}/nowhere`);
      const outside = await request(app.getHttpServer()).get('/nowhere');
      const list = await send('get', `/api/organizations/${leagueA}/players`);

      expect([inside.status, outside.status, list.status]).toEqual([404, 404, 200]);
      for (const response of [inside, outside]) {
        expect(response.headers['cache-control']).toBe('no-store');
        expect(response.headers['x-request-id']).toEqual(expect.any(String));
      }
      expect(list.headers['cache-control']).toBeUndefined();
    });

    it('masks an ObjectId written in uppercase and reveals the CURP as with the lowercase id', async () => {
      await saveCurp(playerId, CURP);
      lines.length = 0;

      const response = await send('post', revealOf(playerId.toUpperCase()));
      await flushLogs();

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual({ curp: CURP });
      const urls = parsedLines(lines)
        .filter((line) => line.res !== undefined)
        .map((line) => line.req?.url);
      expect(urls).toEqual([`/api/organizations/${leagueA}/players/${MASKED_PATH_SEGMENT}/identity/reveal`]);
    });

    it('keeps a CURP saved through an uppercase player id readable through the lowercase one', async () => {
      await saveCurp(playerId.toUpperCase(), CURP);

      const shown = await send('get', `/api/organizations/${leagueA}/players/${playerId}/identity`);
      const revealed = await send('post', revealOf(playerId));

      expect([shown.status, revealed.status]).toEqual([200, 200]);
      expect(revealed.body).toStrictEqual({ curp: CURP });
    });

    it('answers 401 and 403 with only the error code, so a missing no-store exposes no CURP', async () => {
      const scorer = await memberWith(LEAGUE_ROLES.SCORER, leagueA);
      await saveCurp(playerId, CURP);

      const responses = [
        await send('post', revealOf(playerId), undefined, null),
        await send('post', searchOf(), { curp: CURP }, null),
        await send('post', revealOf(playerId), undefined, scorer),
        await send('post', searchOf(), { curp: CURP }, scorer),
      ];

      expect(responses.map(({ status }) => status)).toEqual([401, 401, 403, 403]);
      for (const { body } of responses) {
        expect(Object.keys(body as object)).toEqual(['code']);
      }
    });

    it('writes exactly one entry per request when reveals and searches arrive at the same time', async () => {
      await saveCurp(playerId, CURP);
      await auditLogModel.collection.deleteMany({});

      const responses = await Promise.all([
        ...Array.from({ length: 4 }, () => send('post', revealOf(playerId))),
        ...Array.from({ length: 3 }, () => send('post', searchOf(), { curp: CURP })),
        ...Array.from({ length: 2 }, () => send('post', searchOf(), { curp: OTHER_CURP })),
      ]);

      expect(responses.map(({ status }) => status)).toEqual([200, 200, 200, 200, 200, 200, 200, 404, 404]);
      expect(await auditOf('playerIdentity.revealed')).toHaveLength(4);
      const searches = await auditOf('player.searchedByCurp');
      expect(searches.map(({ reason }) => reason).sort()).toEqual(['found', 'found', 'found', 'notFound', 'notFound']);
      expect(JSON.stringify(searches)).not.toMatch(ANY_CURP);
    });

    it.each([
      ['an array', { curp: [buildSyntheticCurp({ birthDate: '900615' })] }],
      ['a query operator', { curp: { $ne: '' } }],
      ['a regular expression object', { curp: { $regex: '^XXXX' } }],
      ['an extra property', { curp: buildSyntheticCurp({ birthDate: '900615' }), leagueId: MISSING_ID }],
      ['no body at all', {}],
    ])('rejects %s as VALIDATION_FAILED, records nothing and echoes no value', async (_label, payload) => {
      await saveCurp(playerId, CURP);
      await auditLogModel.collection.deleteMany({});

      const response = await send('post', searchOf(), payload);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      expectNoCurpIn(response.text);
      expect(response.text).not.toContain(MISSING_ID);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(await auditLogModel.countDocuments().exec()).toBe(0);
    });

    it.each([
      ['a Cyrillic letter that looks like X', `\u0425${CURP.slice(1)}`],
      ['a fullwidth first letter', `\uFF38${CURP.slice(1)}`],
      ['a combining accent', `${CURP.slice(0, 5)}\u0301${CURP.slice(5)}`],
      ['inner spaces', `${CURP.slice(0, 9)} ${CURP.slice(9)}`],
      ['a zero-width space', `${CURP.slice(0, 9)}\u200B${CURP.slice(9)}`],
    ])('rejects %s as PLAYER_CURP_INVALID before any lookup or audit', async (_label, curp) => {
      await saveCurp(playerId, CURP);
      await auditLogModel.collection.deleteMany({});

      const response = await send('post', searchOf(), { curp });

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'PLAYER_CURP_INVALID' });
      expect(await auditLogModel.countDocuments().exec()).toBe(0);
    });

    it('answers 400 VALIDATION_FAILED for an organization id that is not an ObjectId, and records nothing', async () => {
      const superAdmin = await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] }));

      const responses = [
        await send('post', searchOf('not-an-id'), { curp: CURP }, superAdmin),
        await send('post', revealOf(playerId, 'not-an-id'), undefined, superAdmin),
      ];

      expect(responses.map(({ status }) => status)).toEqual([400, 400]);
      expect(await auditLogModel.countDocuments().exec()).toBe(0);
    });

    it('answers a super admin 404 PLAYER_NOT_FOUND for a reveal under an organization that does not exist', async () => {
      const superAdmin = await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] }));
      await saveCurp(playerId, CURP);
      await auditLogModel.collection.deleteMany({});

      const response = await send('post', revealOf(playerId, MISSING_ID), undefined, superAdmin);

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
      expect(await auditLogModel.countDocuments().exec()).toBe(0);
    });

    it('lets the board of another league reveal nothing of this league through its own organization', async () => {
      await saveCurp(playerId, CURP);
      await auditLogModel.collection.deleteMany({});

      const response = await send('post', revealOf(playerId, leagueB), undefined, boardOfB);

      expect(response.status).toBe(404);
      expectNoCurpIn(response.text);
      expect(await auditOf('playerIdentity.revealed')).toEqual([]);
    });
  });
});
