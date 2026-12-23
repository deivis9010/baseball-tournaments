// One app for the whole file: nestjs-pino keeps the first recording stream (see `auth-logs.e2e-spec.ts`),
// so every request of these tests is also checked for CURPs in the logs.
import { Writable } from 'node:stream';
import { CURP_NOTICE_VERSION, LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import { PARAMS_PROVIDER_TOKEN, type Params } from 'nestjs-pino';
import type { Options } from 'pino-http';
import request from 'supertest';
import { buildLoggerParams } from '../../src/common/logging/logger-params';
import { Clock } from '../../src/common/time/clock';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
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
import { FAKE_CLOCK_START, FakeClock } from '../helpers/fake-clock';

const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
const CURP = buildSyntheticCurp({ birthDate: '900615' });
const OTHER_CURP = buildSyntheticCurp({ birthDate: '910615' });
const MASKED = `${'•'.repeat(14)}${CURP.slice(-4)}`;
/** The birth date in every synthetic CURP of this file starts like this; no log or error may hold it. */
const ANY_CURP = /XXXX\d{6}/i;

function body(curp: string, overrides: object = {}): object {
  return { curp, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true, ...overrides };
}

/** Lets pino-http write the log line of a response that supertest has already received. */
async function flushLogs(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe('Player identity (e2e)', () => {
  const lines: string[] = [];
  const clock = new FakeClock();
  let app: NestExpressApplication;
  let identityModel: Model<PlayerIdentity>;
  let auditLogModel: Model<AuditLog>;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let leagueA: string;
  let leagueB: string;
  let playerId: string;
  let board: UserRecord;
  let boardOfB: UserRecord;

  function identityOf(id: string, leagueId = leagueA): string {
    return `/api/organizations/${leagueId}/players/${id}/identity`;
  }

  /** The token is signed for each request, because the tests move the clock past its expiry. */
  async function send(
    method: 'get' | 'put',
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

  async function identityAudit(): Promise<Record<string, unknown>[]> {
    return auditLogModel
      .find({ entityType: 'playerIdentity' })
      .sort({ _id: 1 })
      .lean<Record<string, unknown>[]>()
      .exec();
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
      providers: [
        { provide: PARAMS_PROVIDER_TOKEN, useValue: params },
        UNTHROTTLED,
        { provide: Clock, useValue: clock },
      ],
    });
    identityModel = app.get<Model<PlayerIdentity>>(getModelToken(PlayerIdentity.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    // Transactions need the collections to exist, and the concurrency tests need the unique indexes.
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
    clock.set(FAKE_CLOCK_START);
    await identityModel.deleteMany({});
    await auditLogModel.collection.deleteMany({});
    playerId = await createPlayer();
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('saving and reading', () => {
    it('answers hasCurp false for a player without a CURP, never cached', async () => {
      const response = await send('get', identityOf(playerId));

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual({ hasCurp: false });
      expect(response.headers['cache-control']).toBe('no-store');
    });

    it('normalizes the CURP and answers it masked, the same from PUT and GET', async () => {
      const saved = await send('put', identityOf(playerId), body(`  ${CURP.toLowerCase()} `));
      const read = await send('get', identityOf(playerId));

      expect(saved.status).toBe(200);
      expect(saved.headers['cache-control']).toBe('no-store');
      expect(saved.body).toStrictEqual({
        hasCurp: true,
        curpMasked: MASKED,
        noticeVersion: CURP_NOTICE_VERSION,
        noticeAcceptedAt: FAKE_CLOCK_START.toISOString(),
      });
      expect(read.body).toStrictEqual(saved.body);
    });

    it('stores no plaintext CURP in any collection, and nothing about it in the player', async () => {
      await send('put', identityOf(playerId), body(CURP));

      const connection = app.get<Connection>(getConnectionToken());
      const raw = await identityModel.collection.find().toArray();
      const player = await connection.collection('players').findOne({ _id: new Types.ObjectId(playerId) });
      expect(raw).toHaveLength(1);
      expect(Object.keys(raw[0] ?? {}).sort()).toEqual(
        [
          '_id',
          'createdAt',
          'curpEncrypted',
          'curpHash',
          'leagueId',
          'noticeAcceptedAt',
          'noticeVersion',
          'playerId',
          'updatedAt',
        ].sort(),
      );
      expect(JSON.stringify(raw)).not.toMatch(ANY_CURP);
      expect(Object.keys(player ?? {}).filter((key) => /curp|identity|notice/i.test(key))).toEqual([]);
      expect(await auditLogModel.collection.countDocuments()).toBeGreaterThan(0);
      expect(JSON.stringify(await auditLogModel.collection.find().toArray())).not.toMatch(ANY_CURP);
    });

    it('does not decrypt a ciphertext copied to the document of another player', async () => {
      const otherId = await createPlayer();
      await send('put', identityOf(playerId), body(CURP));
      await send('put', identityOf(otherId), body(OTHER_CURP));
      const source = await identityModel.collection.findOne({ playerId: new Types.ObjectId(playerId) });

      await identityModel.collection.updateOne(
        { playerId: new Types.ObjectId(otherId) },
        { $set: { curpEncrypted: source?.curpEncrypted as unknown } },
      );
      const response = await send('get', identityOf(otherId));

      expect(response.status).toBe(500);
      expect(response.body).toMatchObject({ code: 'INTERNAL_ERROR' });
      expect(response.text).not.toMatch(ANY_CURP);
    });

    it('accepts the same CURP in two leagues, with unrelated fingerprints', async () => {
      const inB = await createPlayer(leagueB);

      const first = await send('put', identityOf(playerId), body(CURP));
      const second = await send('put', identityOf(inB, leagueB), body(CURP), boardOfB);

      expect([first.status, second.status]).toEqual([200, 200]);
      expect(await identityModel.distinct('curpHash').exec()).toHaveLength(2);
    });
  });

  describe('conflicts', () => {
    it('answers 409 PLAYER_CURP_TAKEN without saying who has it', async () => {
      const otherId = await createPlayer();
      await send('put', identityOf(playerId), body(CURP));

      const response = await send('put', identityOf(otherId), body(CURP));

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'PLAYER_CURP_TAKEN' });
      expect((await send('get', identityOf(otherId))).body).toStrictEqual({ hasCurp: false });
    });

    it.each([{}, { replace: false }])('keeps the CURP already set when the body has %j', async (overrides) => {
      await send('put', identityOf(playerId), body(CURP));

      const response = await send('put', identityOf(playerId), body(OTHER_CURP, overrides));

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'PLAYER_CURP_ALREADY_SET' });
      expect((await send('get', identityOf(playerId))).body).toMatchObject({ curpMasked: MASKED });
      expect(await identityAudit()).toHaveLength(1);
    });

    it('corrects the CURP with replace, frees the old one and records only the field name', async () => {
      const otherId = await createPlayer();
      await send('put', identityOf(playerId), body(CURP));
      clock.advanceMs(60_000);

      const response = await send('put', identityOf(playerId), body(OTHER_CURP, { replace: true }));

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({
        curpMasked: `${'•'.repeat(14)}${OTHER_CURP.slice(-4)}`,
        noticeAcceptedAt: new Date(FAKE_CLOCK_START.getTime() + 60_000).toISOString(),
      });
      expect((await send('put', identityOf(otherId), body(CURP))).status).toBe(200);
      const entries = await identityAudit();
      expect(entries.slice(0, 2)).toMatchObject([
        { action: 'playerIdentity.set', changedFields: ['curp'] },
        { action: 'playerIdentity.replaced', changedFields: ['curp'] },
      ]);
      expect(entries.map(({ entityId }) => String(entityId))).toEqual([playerId, playerId, otherId]);
      expect(JSON.stringify(entries)).not.toMatch(/XXXX|XXX\d|•/);
    });

    it('does not take the CURP of another player when replacing', async () => {
      const otherId = await createPlayer();
      await send('put', identityOf(playerId), body(CURP));
      await send('put', identityOf(otherId), body(OTHER_CURP));

      const response = await send('put', identityOf(otherId), body(CURP, { replace: true }));

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'PLAYER_CURP_TAKEN' });
    });

    it('lets only one of several players take the same CURP at once', async () => {
      const ids = [playerId, ...(await Promise.all([createPlayer(), createPlayer(), createPlayer()]))];

      const responses = await Promise.all(ids.map((id) => send('put', identityOf(id), body(CURP))));

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409, 409, 409]);
      for (const { body: error } of responses.filter(({ status }) => status === 409)) {
        expect(error).toStrictEqual({ code: 'PLAYER_CURP_TAKEN' });
      }
      expect(await identityModel.countDocuments().exec()).toBe(1);
      expect(await identityAudit()).toHaveLength(1);
    });

    it('lets only one of several first saves of a player win, and keeps what it saved', async () => {
      const curps = ['920615', '930615', '940615', '950615'].map((birthDate) => buildSyntheticCurp({ birthDate }));

      const responses = await Promise.all(curps.map((curp) => send('put', identityOf(playerId), body(curp))));

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409, 409, 409]);
      for (const { body: error } of responses.filter(({ status }) => status === 409)) {
        expect(error).toStrictEqual({ code: 'PLAYER_CURP_ALREADY_SET' });
      }
      const winner = responses.find(({ status }) => status === 200);
      expect((await send('get', identityOf(playerId))).body).toStrictEqual(winner?.body);
      expect(await identityAudit()).toHaveLength(1);
    });
  });

  describe('rejected bodies', () => {
    it.each([
      ['a wrong check digit', CURP.slice(0, 17) + String((Number(CURP.slice(17)) + 1) % 10)],
      ['an empty text', ''],
      ['a longer text', `${CURP}0`],
    ])('answers 400 PLAYER_CURP_INVALID for %s, without repeating it', async (_label, curp) => {
      const response = await send('put', identityOf(playerId), body(curp));

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'PLAYER_CURP_INVALID' });
    });

    it.each([{ noticeAccepted: false }, { noticeVersion: 'v0' }, { noticeVersion: '' }])(
      'answers 400 PLAYER_NOTICE_NOT_ACCEPTED for %j',
      async (overrides) => {
        const response = await send('put', identityOf(playerId), body(CURP, overrides));

        expect(response.status).toBe(400);
        expect(response.body).toStrictEqual({ code: 'PLAYER_NOTICE_NOT_ACCEPTED' });
        expect(await identityModel.countDocuments().exec()).toBe(0);
      },
    );

    it.each([
      [{ curp: { $ne: CURP } }, 'curp'],
      [{ curp: [CURP] }, 'curp'],
      [{ noticeAccepted: 'true' }, 'noticeAccepted'],
      [{ noticeAccepted: undefined }, 'noticeAccepted'],
      [{ noticeVersion: 1 }, 'noticeVersion'],
      [{ replace: 'true' }, 'replace'],
      [{ replace: null }, 'replace'],
      [{ curpHash: CURP }, 'curpHash'],
    ])('answers 400 VALIDATION_FAILED for %j, naming only the field', async (overrides, field) => {
      const response = await send('put', identityOf(playerId), body(CURP, overrides));

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [expect.objectContaining({ field })],
      });
      expect(response.text).not.toMatch(ANY_CURP);
    });
  });

  describe('minors', () => {
    const BORN_JUNE_15_2008 = buildSyntheticCurp({ birthDate: '080615', differentiator: 'A' });
    const BORN_LEAP_DAY_2008 = buildSyntheticCurp({ birthDate: '080229', differentiator: 'A' });

    // Mérida is UTC-6 all year.
    it.each([
      ['the day before the 18th birthday', BORN_JUNE_15_2008, '2026-06-14T18:00:00Z', 400],
      ['when it is the birthday in UTC but not in the league', BORN_JUNE_15_2008, '2026-06-15T05:59:59Z', 400],
      ['from midnight of the birthday in the league', BORN_JUNE_15_2008, '2026-06-15T06:00:00Z', 200],
      ['born on February 29, on February 28', BORN_LEAP_DAY_2008, '2026-02-28T18:00:00Z', 400],
      ['born on February 29, on March 1 in UTC only', BORN_LEAP_DAY_2008, '2026-03-01T05:00:00Z', 400],
      ['born on February 29, on March 1', BORN_LEAP_DAY_2008, '2026-03-01T06:00:00Z', 200],
    ])('%s', async (_label, curp, now, status) => {
      clock.set(new Date(now));

      const response = await send('put', identityOf(playerId), body(curp));

      expect(response.status).toBe(status);
      if (status === 400) expect(response.body).toStrictEqual({ code: 'PLAYER_CURP_MINOR' });
      expect(await identityModel.countDocuments().exec()).toBe(status === 200 ? 1 : 0);
    });
  });

  describe('access', () => {
    it.each(['get', 'put'] as const)('answers 401 without a session (%s)', async (method) => {
      const response = await send(method, identityOf(playerId), method === 'put' ? body(CURP) : undefined, null);

      expect(response.status).toBe(401);
    });

    it.each([LEAGUE_ROLES.SCORER, LEAGUE_ROLES.MANAGER])('answers 403 to a %s on both routes', async (role) => {
      const member = await memberWith(role, leagueA);

      const read = await send('get', identityOf(playerId), undefined, member);
      const write = await send('put', identityOf(playerId), body(CURP), member);

      expect([read.status, write.status]).toEqual([403, 403]);
      expect(await identityModel.countDocuments().exec()).toBe(0);
    });

    it('answers 403 to the board of another league', async () => {
      const read = await send('get', identityOf(playerId), undefined, boardOfB);
      const write = await send('put', identityOf(playerId), body(CURP), boardOfB);

      expect([read.status, write.status]).toEqual([403, 403]);
    });

    it('answers 404 PLAYER_NOT_FOUND for a player of another league or a missing one', async () => {
      await send('put', identityOf(playerId), body(CURP));

      for (const path of [identityOf(playerId, leagueB), identityOf(MISSING_ID, leagueB)]) {
        const read = await send('get', path, undefined, boardOfB);
        const write = await send('put', path, body(OTHER_CURP, { replace: true }), boardOfB);

        expect([read.status, write.status]).toEqual([404, 404]);
        expect(read.body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
        expect(write.body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
      }
    });

    it('lets a super admin write, but not under an organization that does not exist', async () => {
      const superAdmin = await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] }));

      const saved = await send('put', identityOf(playerId), body(CURP), superAdmin);
      const missing = await send('put', identityOf(playerId, MISSING_ID), body(CURP), superAdmin);

      expect(saved.status).toBe(200);
      expect(missing.status).toBe(404);
      expect(missing.body).toMatchObject({ code: 'ORGANIZATION_NOT_FOUND' });
    });
  });

  it('writes no CURP, ciphertext or fingerprint to the logs, whatever the answer', async () => {
    const otherId = await createPlayer();
    lines.length = 0;

    const statuses = [
      await send('put', identityOf(playerId), body(CURP)),
      await send('get', identityOf(playerId)),
      await send('put', identityOf(playerId), body(OTHER_CURP)),
      await send('put', identityOf(otherId), body(CURP)),
      await send('put', identityOf(otherId), body(`${CURP}0`)),
      await send('put', identityOf(otherId), body(CURP, { curp: { value: CURP } })),
    ].map(({ status }) => status);
    // Invalid JSON: the parser's own message quotes the body.
    const malformed = await request(app.getHttpServer())
      .put(identityOf(otherId))
      .set('Content-Type', 'application/json')
      .send(`{ "curp": ${CURP} }`);
    // An unexpected error is logged with its stack.
    const stored = await identityModel.collection.findOne({ playerId: new Types.ObjectId(playerId) });
    await identityModel.collection.updateMany({}, { $set: { curpEncrypted: 'broken' } });
    const broken = await send('get', identityOf(playerId));
    await flushLogs();

    expect(statuses).toEqual([200, 200, 409, 409, 400, 400]);
    expect([malformed.status, broken.status]).toEqual([400, 500]);
    expect(malformed.text).not.toMatch(ANY_CURP);
    const output = lines.join('\n');
    expect(output).toContain('/identity');
    expect(output).not.toMatch(ANY_CURP);
    expect(output).not.toContain('•');
    expect(output).not.toContain(String(stored?.curpHash));
    expect(output).not.toContain(String(stored?.curpEncrypted));
  });
});
