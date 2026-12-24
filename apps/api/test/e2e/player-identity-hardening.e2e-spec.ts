// A file of its own: nestjs-pino keeps the first recording stream of the module registry (see
// `auth-logs.e2e-spec.ts`), and these tests break pieces of the app on purpose (spies on the audit log).
import { Writable } from 'node:stream';
import {
  computeCurpCheckDigit,
  CURP_INPUT_MAX_LENGTH,
  CURP_NOTICE_VERSION,
  LEAGUE_ROLES,
} from '@baseball-tournaments/contracts/baseball';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import { PARAMS_PROVIDER_TOKEN, type Params } from 'nestjs-pino';
import type { Options } from 'pino-http';
import request from 'supertest';
import { buildLoggerParams } from '../../src/common/logging/logger-params';
import { Clock } from '../../src/common/time/clock';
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
import { FAKE_CLOCK_START, FakeClock } from '../helpers/fake-clock';

const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
const CURP = buildSyntheticCurp({ birthDate: '900615' });
const OTHER_CURP = buildSyntheticCurp({ birthDate: '910615' });
/** Every synthetic CURP of this file starts like this; no log or error may hold it. */
const ANY_CURP = /XXXX\d{6}/i;

/** A synthetic CURP whose first letter is `Ñ`, composed (NFC) as stored. */
function curpWithEnye(): string {
  const first17 = 'ÑXXX900615HYNXXX0';
  return first17 + computeCurpCheckDigit(first17);
}

function body(curp: unknown, overrides: object = {}): object {
  return { curp, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true, ...overrides };
}

async function flushLogs(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe('Player identity, hardening (e2e)', () => {
  const lines: string[] = [];
  const clock = new FakeClock();
  let app: NestExpressApplication;
  let identityModel: Model<PlayerIdentity>;
  let auditLogModel: Model<AuditLog>;
  let auditLog: AuditLogService;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let leagueA: string;
  let board: UserRecord;
  let playerId: string;

  function identityOf(id: string, leagueId = leagueA): string {
    return `/api/organizations/${leagueId}/players/${id}/identity`;
  }

  async function send(
    method: 'get' | 'put',
    path: string,
    payload?: object,
    user: UserRecord = board,
  ): Promise<request.Response> {
    const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
    const test = request(app.getHttpServer())[method](path).set('Authorization', `Bearer ${token}`);
    return payload === undefined ? test : test.send(payload);
  }

  async function createPlayer(leagueId = leagueA): Promise<string> {
    return (await app.get(PlayersService).create(leagueId, buildPlayerInput(), SYSTEM_CONTEXT)).id;
  }

  async function identityAuditCount(): Promise<number> {
    return auditLogModel.countDocuments({ entityType: 'playerIdentity' }).exec();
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
    auditLog = app.get(AuditLogService);
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    await Promise.all(
      [Player.name, PlayerIdentity.name, Organization.name, Membership.name, User.name, AuditLog.name].map((name) =>
        app.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );
    leagueA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    board = await users.create(buildUserInput());
    await organizations.addMembership(leagueA, { userId: board.id, role: LEAGUE_ROLES.BOARD }, SYSTEM_CONTEXT);
  });

  beforeEach(async () => {
    clock.set(FAKE_CLOCK_START);
    await identityModel.deleteMany({});
    await auditLogModel.collection.deleteMany({});
    playerId = await createPlayer();
    lines.length = 0;
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('when the audit entry cannot be written', () => {
    it('stores no first CURP, so it stays free afterwards', async () => {
      jest.spyOn(auditLog, 'record').mockRejectedValueOnce(new Error('fake audit outage'));

      const failed = await send('put', identityOf(playerId), body(CURP));

      expect(failed.status).toBe(500);
      expect(failed.body).toStrictEqual({ code: 'INTERNAL_ERROR' });
      expect(await identityModel.countDocuments().exec()).toBe(0);
      expect((await send('put', identityOf(await createPlayer()), body(CURP))).status).toBe(200);
    });

    it('keeps the previous CURP when a replace fails', async () => {
      await send('put', identityOf(playerId), body(CURP));
      jest.spyOn(auditLog, 'record').mockRejectedValueOnce(new Error('fake audit outage'));

      const failed = await send('put', identityOf(playerId), body(OTHER_CURP, { replace: true }));

      expect(failed.status).toBe(500);
      expect((await send('get', identityOf(playerId))).body).toMatchObject({
        curpMasked: `${'•'.repeat(14)}${CURP.slice(-4)}`,
      });
      expect(await identityAuditCount()).toBe(1);
    });
  });

  it('answers a generic 500 and logs no fingerprint when a raw duplicate key error escapes the transaction', async () => {
    const otherId = await createPlayer();
    await send('put', identityOf(otherId), body(CURP));
    const stored = await identityModel.collection.findOne({ playerId: new Types.ObjectId(otherId) });
    const hash = String(stored?.curpHash);
    // A genuine E11000 from the driver (its message and keyValue hold the fingerprint), not mapped to a 409.
    jest.spyOn(auditLog, 'record').mockImplementationOnce(async () => {
      await identityModel.collection.insertOne({
        leagueId: new Types.ObjectId(leagueA),
        playerId: new Types.ObjectId(),
        curpHash: hash,
      });
      throw new Error('expected the insert to break the unique index');
    });
    lines.length = 0;

    const response = await send('put', identityOf(playerId), body(OTHER_CURP));
    await flushLogs();

    expect(response.status).toBe(500);
    expect(response.body).toStrictEqual({ code: 'INTERNAL_ERROR' });
    expect(response.text).not.toContain(hash);
    const output = lines.join('\n');
    expect(output).toContain('Unexpected error');
    expect(output).not.toContain(hash);
    expect(output).not.toMatch(ANY_CURP);
    expect(await identityModel.countDocuments().exec()).toBe(1);
  });

  describe('concurrency', () => {
    it('answers PLAYER_CURP_ALREADY_SET, never TAKEN, to simultaneous first saves of the same CURP for one player', async () => {
      const responses = await Promise.all([1, 2, 3, 4].map(() => send('put', identityOf(playerId), body(CURP))));

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409, 409, 409]);
      for (const { body: error } of responses.filter(({ status }) => status === 409)) {
        expect(error).toStrictEqual({ code: 'PLAYER_CURP_ALREADY_SET' });
      }
      expect(await identityAuditCount()).toBe(1);
    });

    it('applies simultaneous replaces one after the other, with one audit entry each', async () => {
      await send('put', identityOf(playerId), body(CURP));
      const curps = ['920615', '930615', '940615'].map((birthDate) => buildSyntheticCurp({ birthDate }));

      const responses = await Promise.all(
        curps.map((curp) => send('put', identityOf(playerId), body(curp, { replace: true }))),
      );

      expect(responses.map(({ status }) => status)).toEqual([200, 200, 200]);
      expect(await identityModel.countDocuments().exec()).toBe(1);
      expect(await auditLogModel.countDocuments({ action: 'playerIdentity.replaced' }).exec()).toBe(3);
      const final = (await send('get', identityOf(playerId))).body as { curpMasked: string };
      expect(curps.map((curp) => curp.slice(-4))).toContain(final.curpMasked.slice(-4));
    });

    it('gives a CURP to only one player when one replaces to it while another saves it first', async () => {
      const otherId = await createPlayer();
      await send('put', identityOf(playerId), body(OTHER_CURP));

      const [replaced, created] = await Promise.all([
        send('put', identityOf(playerId), body(CURP, { replace: true })),
        send('put', identityOf(otherId), body(CURP)),
      ]);

      expect([replaced.status, created.status].sort()).toEqual([200, 409]);
      const loser = replaced.status === 409 ? replaced : created;
      expect(loser.body).toStrictEqual({ code: 'PLAYER_CURP_TAKEN' });
      expect(await identityAuditCount()).toBe(2);
    });
  });

  describe('normalization', () => {
    it('treats an Ñ sent decomposed (N + combining tilde) as the same CURP', async () => {
      const otherId = await createPlayer();
      await send('put', identityOf(playerId), body(curpWithEnye()));

      const response = await send('put', identityOf(otherId), body(curpWithEnye().normalize('NFD')));

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'PLAYER_CURP_TAKEN' });
    });

    it.each([
      ['full-width letters', CURP.replace(/X/g, '\uFF38')],
      ['a Cyrillic lookalike', CURP.replace('X', '\u0425')],
      ['an inner space', `${CURP.slice(0, 9)} ${CURP.slice(9)}`],
      ['a zero-width space', `${CURP.slice(0, 5)}\u200B${CURP.slice(5)}`],
    ])('rejects %s as PLAYER_CURP_INVALID and stores nothing', async (_label, curp) => {
      const response = await send('put', identityOf(playerId), body(curp));

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'PLAYER_CURP_INVALID' });
      expect(await identityModel.countDocuments().exec()).toBe(0);
    });

    it('rejects a text longer than CURP_INPUT_MAX_LENGTH as VALIDATION_FAILED before normalizing it', async () => {
      const response = await send(
        'put',
        identityOf(playerId),
        body(` ${CURP} `.padEnd(CURP_INPUT_MAX_LENGTH + 1, ' ')),
      );

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'curp', constraints: ['maxLength'] }],
      });
      expect(response.text).not.toMatch(ANY_CURP);
      expect(await identityModel.countDocuments().exec()).toBe(0);
    });

    it('accepts a CURP with outer spaces up to CURP_INPUT_MAX_LENGTH', async () => {
      const response = await send('put', identityOf(playerId), body(` ${CURP}`.padEnd(CURP_INPUT_MAX_LENGTH, ' ')));

      expect(response.status).toBe(200);
    });

    it.each([123456789, null, true])('rejects the non-text %j as VALIDATION_FAILED', async (curp) => {
      const response = await send('put', identityOf(playerId), body(curp));

      expect(response.status).toBe(400);
      // The length check fails for a non-text too, as in every DTO with `MaxTextLength`.
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [{ field: 'curp', constraints: ['isString', 'maxLength'] }],
      });
    });
  });

  describe('birth date', () => {
    it('reads a digit differentiator as the 1900s: born in 1908 is an adult', async () => {
      const response = await send('put', identityOf(playerId), body(buildSyntheticCurp({ birthDate: '080615' })));

      expect(response.status).toBe(200);
    });

    it('rejects a birth date in the future as a minor', async () => {
      const curp = buildSyntheticCurp({ birthDate: '300101', differentiator: 'B' });

      const response = await send('put', identityOf(playerId), body(curp));

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code: 'PLAYER_CURP_MINOR' });
    });

    it('checks the notice before the CURP, so an unaccepted notice never reveals whether the CURP is valid', async () => {
      const response = await send('put', identityOf(playerId), body('not-a-curp', { noticeAccepted: false }));

      expect(response.body).toStrictEqual({ code: 'PLAYER_NOTICE_NOT_ACCEPTED' });
    });
  });

  describe('access', () => {
    it.each(['get', 'put'] as const)(
      'answers 400 VALIDATION_FAILED for an id that is not an ObjectId (%s)',
      async (method) => {
        const response = await send(method, identityOf('not-an-id'), method === 'put' ? body(CURP) : undefined);

        expect(response.status).toBe(400);
        expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
          fields: [{ field: 'id', constraints: ['isMongoId'] }],
        });
      },
    );

    it('answers 403 to an account that belongs to no organization', async () => {
      const stranger = await users.create(buildUserInput());

      const read = await send('get', identityOf(playerId), undefined, stranger);
      const write = await send('put', identityOf(playerId), body(CURP), stranger);

      expect([read.status, write.status]).toEqual([403, 403]);
      expect(await identityModel.countDocuments().exec()).toBe(0);
    });
  });

  it('marks error responses of both routes as not cacheable too', async () => {
    await send('put', identityOf(playerId), body(CURP));

    const responses = [
      await send('put', identityOf(playerId), body(OTHER_CURP)),
      await send('put', identityOf(playerId), body(CURP, { noticeAccepted: false })),
      await send('put', identityOf(playerId), body(CURP, { unknown: true })),
      await send('get', identityOf(new Types.ObjectId().toHexString())),
      await send('get', identityOf('not-an-id')),
    ];

    expect(responses.map(({ status }) => status)).toEqual([409, 400, 400, 404, 400]);
    expect(responses.map(({ headers }) => headers['cache-control'])).toEqual(Array(5).fill('no-store'));
  });

  describe('what the client sent back to itself', () => {
    it('logs no CURP sent as the name of an unknown property, even though the error names it', async () => {
      const response = await send('put', identityOf(playerId), { ...body(CURP), [OTHER_CURP]: true });
      await flushLogs();

      expect(response.status).toBe(400);
      expect(lines.join('\n')).not.toContain(OTHER_CURP);
    });
  });
});
