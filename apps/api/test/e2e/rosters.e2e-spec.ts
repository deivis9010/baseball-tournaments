// One app for the whole file: nestjs-pino keeps the first recording stream (see `auth-logs.e2e-spec.ts`),
// so the requests of these tests are also checked for CURPs in the logs.
import { Writable } from 'node:stream';
import { CURP_NOTICE_VERSION, LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type Connection, type Model, Types } from 'mongoose';
import { PARAMS_PROVIDER_TOKEN, type Params } from 'nestjs-pino';
import type { Options } from 'pino-http';
import request from 'supertest';
import { buildLoggerParams } from '../../src/common/logging/logger-params';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import type { UserRecord } from '../../src/core/users/users.types';
import { Category } from '../../src/modules/categories/schemas/category.schema';
import { PlayerIdentity } from '../../src/modules/players/identity/schemas/player-identity.schema';
import { PlayersService } from '../../src/modules/players/players.service';
import { Player } from '../../src/modules/players/schemas/player.schema';
import { RostersRepository } from '../../src/modules/rosters/rosters.repository';
import { RosterEntry } from '../../src/modules/rosters/schemas/roster-entry.schema';
import { Season } from '../../src/modules/seasons/schemas/season.schema';
import { TeamEntry } from '../../src/modules/team-entries/schemas/team-entry.schema';
import { Team } from '../../src/modules/teams/schemas/team.schema';
import { Tournament } from '../../src/modules/tournaments/schemas/tournament.schema';
import { buildCategoryInput } from '../builders/category.builder';
import { buildSyntheticCurp } from '../builders/curp.builder';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildPlayerInput } from '../builders/player.builder';
import { buildTeamInput } from '../builders/team.builder';
import { buildTournamentInput, type TournamentReferences } from '../builders/tournament.builder';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';
import { UNTHROTTLED } from '../helpers/unthrottled';
import { expectErrorBody } from '../helpers/expect-error-body';

const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
const CURP = buildSyntheticCurp({ birthDate: '900615' });
const OTHER_CURP = buildSyntheticCurp({ birthDate: '910615' });
const MINOR_CURP = buildSyntheticCurp({ birthDate: '150615', differentiator: 'A' });
/** The birth date in every synthetic CURP of this file starts like this; no log, audit entry or error may hold it. */
const ANY_CURP = /XXXX\d{6}/i;
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function idOf(body: unknown): string {
  if (!isRecord(body) || typeof body.id !== 'string') throw new Error('expected a body with an id');
  return body.id;
}

function itemsOf(body: unknown): Record<string, unknown>[] {
  if (!isRecord(body) || !Array.isArray(body.items)) throw new Error('expected a page body');
  return (body.items as unknown[]).filter(isRecord);
}

function newPlayer(curp?: string, overrides: object = {}): object {
  return {
    newPlayer: {
      firstName: 'Jugador',
      lastName: 'Nuevo',
      ...(curp === undefined ? {} : { curp, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true }),
      ...overrides,
    },
    number: 7,
    positions: ['pitcher'],
  };
}

/** Lets pino-http write the log line of a response that supertest has already received. */
async function flushLogs(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 50));
}

describe('Roster entries (e2e)', () => {
  const lines: string[] = [];
  let app: NestExpressApplication;
  let rosterModel: Model<RosterEntry>;
  let playerModel: Model<Player>;
  let identityModel: Model<PlayerIdentity>;
  let auditLogModel: Model<AuditLog>;
  let tournamentModel: Model<Tournament>;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let leagueA: string;
  let leagueB: string;
  let references: TournamentReferences;
  let board: UserRecord;
  let scorer: UserRecord;
  let boardOfB: UserRecord;
  let manager: UserRecord;
  let otherManager: UserRecord;
  let tournamentId: string;
  let teamA: string;
  let teamB: string;
  let entryA: string;
  let entryB: string;

  async function send(
    method: 'get' | 'post' | 'put' | 'patch',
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

  function under(organizationId: string, resource: string): string {
    return `/api/organizations/${organizationId}/${resource}`;
  }

  function rosterOf(entry: string, tournament = tournamentId, organizationId = leagueA): string {
    return `${under(organizationId, 'tournaments')}/${tournament}/team-entries/${entry}/roster-entries`;
  }

  async function memberWith(role: string, organizationId: string, teamId?: string): Promise<UserRecord> {
    const user = await users.create(buildUserInput());
    await organizations.addMembership(
      organizationId,
      { userId: user.id, role, ...(teamId === undefined ? {} : { scope: { type: 'team', id: teamId } }) },
      SYSTEM_CONTEXT,
    );
    return user;
  }

  async function createTournament(refs = references, organizationId = leagueA, user = board): Promise<string> {
    const response = await send('post', under(organizationId, 'tournaments'), buildTournamentInput(refs), user);
    expect(response.status).toBe(201);
    return idOf(response.body as unknown);
  }

  async function createTeam(organizationId = leagueA, user = board): Promise<string> {
    const response = await send('post', under(organizationId, 'teams'), buildTeamInput(), user);
    expect(response.status).toBe(201);
    return idOf(response.body as unknown);
  }

  async function register(team: string, tournament = tournamentId, organizationId = leagueA, user = board) {
    const response = await send(
      'post',
      `${under(organizationId, 'tournaments')}/${tournament}/team-entries`,
      { teamId: team },
      user,
    );
    expect(response.status).toBe(201);
    return idOf(response.body as unknown);
  }

  async function createPlayer(): Promise<string> {
    return (await app.get(PlayersService).create(leagueA, buildPlayerInput(), SYSTEM_CONTEXT)).id;
  }

  function propose(entry: string, payload: object, user: UserRecord = manager): Promise<request.Response> {
    return send('post', rosterOf(entry), payload, user);
  }

  function existing(playerId: string, number = 7): object {
    return { playerId, number, positions: ['catcher'] };
  }

  async function changeSettings(tournament: string, changes: object): Promise<void> {
    const response = await send('patch', `${under(leagueA, 'tournaments')}/${tournament}/settings`, {
      changes,
      reason: 'Fake reason: agreed by the board',
    });
    expect(response.status).toBe(200);
  }

  /** Releases the player's entries (in one tournament, or all): there is no release endpoint yet. */
  async function release(playerId: string, tournament?: string): Promise<void> {
    await rosterModel
      .updateMany(
        {
          playerId: new Types.ObjectId(playerId),
          ...(tournament === undefined ? {} : { tournamentId: new Types.ObjectId(tournament) }),
        },
        { $set: { status: 'released', active: false } },
      )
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
      config: { rateLimit: UNLIMITED },
      providers: [{ provide: PARAMS_PROVIDER_TOKEN, useValue: params }, UNTHROTTLED],
    });
    rosterModel = app.get<Model<RosterEntry>>(getModelToken(RosterEntry.name));
    playerModel = app.get<Model<Player>>(getModelToken(Player.name));
    identityModel = app.get<Model<PlayerIdentity>>(getModelToken(PlayerIdentity.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    tournamentModel = app.get<Model<Tournament>>(getModelToken(Tournament.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    await Promise.all(
      [
        RosterEntry.name,
        Player.name,
        PlayerIdentity.name,
        TeamEntry.name,
        Team.name,
        Tournament.name,
        Season.name,
        Category.name,
        Organization.name,
        Membership.name,
        User.name,
        AuditLog.name,
      ].map((name) => app.get<Model<unknown>>(getModelToken(name)).syncIndexes()),
    );
    leagueA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    leagueB = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    board = await memberWith(LEAGUE_ROLES.BOARD, leagueA);
    scorer = await memberWith(LEAGUE_ROLES.SCORER, leagueA);
    boardOfB = await memberWith(LEAGUE_ROLES.BOARD, leagueB);
    const season = await send('post', under(leagueA, 'seasons'), { year: 2026 });
    const category = await send('post', under(leagueA, 'categories'), buildCategoryInput());
    references = { seasonId: idOf(season.body as unknown), categoryId: idOf(category.body as unknown) };
  });

  beforeEach(async () => {
    await Promise.all([
      rosterModel.deleteMany({}),
      playerModel.deleteMany({}),
      identityModel.deleteMany({}),
      tournamentModel.deleteMany({}),
      app.get<Model<TeamEntry>>(getModelToken(TeamEntry.name)).deleteMany({}),
      auditLogModel.collection.deleteMany({}),
    ]);
    tournamentId = await createTournament();
    teamA = await createTeam();
    teamB = await createTeam();
    entryA = await register(teamA);
    entryB = await register(teamB);
    manager = await memberWith(LEAGUE_ROLES.MANAGER, leagueA, teamA);
    otherManager = await memberWith(LEAGUE_ROLES.MANAGER, leagueA, teamB);
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('propose', () => {
    it('lets the manager of the team propose a player of the league', async () => {
      const playerId = await createPlayer();

      const response = await propose(entryA, existing(playerId));

      expect(response.status).toBe(201);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({
        tournamentId,
        teamEntryId: entryA,
        teamId: teamA,
        playerId,
        number: 7,
        positions: ['catcher'],
        status: 'proposed',
        active: true,
        playerSource: 'existing',
        player: { id: playerId, hasCurp: false },
      });
      expect(response.body).not.toHaveProperty('proposedBy');
      expect(response.body).toMatchObject({ revision: 1, resolvedAt: null, rejectionReason: null });
      const audit = await auditLogModel.findOne({ action: 'rosterEntry.proposed' }).lean().exec();
      expect(audit).toMatchObject({ reason: 'existing' });
      expect([String(audit?.entityId), String(audit?.actorId)]).toEqual([idOf(response.body as unknown), manager.id]);
    });

    it('lets the board propose for any team', async () => {
      const response = await propose(entryB, existing(await createPlayer()), board);

      expect(response.status).toBe(201);
    });

    it('creates a new player with a CURP, its identity and the entry in one request', async () => {
      await auditLogModel.collection.deleteMany({});

      const response = await propose(entryA, newPlayer(CURP));

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({
        playerSource: 'created',
        player: { firstName: 'Jugador', lastName: 'Nuevo', hasCurp: true },
      });
      expect(await playerModel.countDocuments().exec()).toBe(1);
      expect(await identityModel.countDocuments().exec()).toBe(1);
      const actions = (await auditLogModel.find().sort({ _id: 1 }).lean().exec()).map(({ action }) => action);
      expect(actions).toEqual(['player.created', 'playerIdentity.set', 'rosterEntry.proposed']);
      expect(response.text).not.toMatch(ANY_CURP);
    });

    it('creates a new player without a CURP', async () => {
      const response = await propose(entryA, newPlayer());

      expect(response.status).toBe(201);
      expect(response.body).toMatchObject({ playerSource: 'created', player: { hasCurp: false } });
      expect(await identityModel.countDocuments().exec()).toBe(0);
    });

    it('links a new player whose CURP the league has to that player: no second player or identity', async () => {
      const first = await propose(entryA, newPlayer(CURP, { firstName: 'Primero' }));
      const tournament = await createTournament();
      const otherEntry = await register(teamB, tournament);

      const second = await send(
        'post',
        rosterOf(otherEntry, tournament),
        newPlayer(` ${CURP.toLowerCase()} `, { firstName: 'Otro', lastName: 'Nombre' }),
        otherManager,
      );

      expect(second.status).toBe(201);
      expect(second.body).toMatchObject({ playerSource: 'matchedByCurp', linkedByCurp: true });
      expect(await playerModel.countDocuments().exec()).toBe(1);
      expect(await identityModel.countDocuments().exec()).toBe(1);
      expect(await auditLogModel.countDocuments({ action: 'rosterEntry.proposed', reason: 'matchedByCurp' })).toBe(1);
      const stored = await rosterModel
        .findOne({ teamEntryId: new Types.ObjectId(otherEntry) })
        .lean()
        .exec();
      expect(String(stored?.playerId)).toBe((first.body as { playerId: string }).playerId);
      expect(stored?.linkedByCurp).toBe(true);
    });

    it('never tells a manager whose CURP it typed: no player in the answer or the roster until approval', async () => {
      await propose(entryA, newPlayer(CURP, { firstName: 'Primero', lastName: 'Titular' }));
      const tournament = await createTournament();
      const otherEntry = await register(teamB, tournament);

      const second = await send('post', rosterOf(otherEntry, tournament), newPlayer(CURP), otherManager);
      const managerRoster = await send('get', rosterOf(otherEntry, tournament), undefined, otherManager);
      const boardRoster = await send('get', rosterOf(otherEntry, tournament), undefined, board);

      expect(second.status).toBe(201);
      expect(second.body).toMatchObject({ playerId: null, player: null, linkedByCurp: true });
      expect(second.text).not.toMatch(/Primero|Titular/);
      expect(managerRoster.body).toMatchObject({ items: [{ playerId: null, player: null, linkedByCurp: true }] });
      expect(managerRoster.text).not.toMatch(/Primero|Titular/);
      expect(boardRoster.body).toMatchObject({
        items: [{ linkedByCurp: true, player: { firstName: 'Primero', lastName: 'Titular', hasCurp: true } }],
      });
    });

    it('shows the board who the player linked by CURP is when the board proposes it', async () => {
      const first = await propose(entryA, newPlayer(CURP, { firstName: 'Primero' }));
      const tournament = await createTournament();
      const otherEntry = await register(teamB, tournament);

      const second = await send('post', rosterOf(otherEntry, tournament), newPlayer(CURP), board);

      expect(second.status).toBe(201);
      expect(second.body).toMatchObject({
        playerId: (first.body as { playerId: string }).playerId,
        playerSource: 'matchedByCurp',
        player: { firstName: 'Primero', hasCurp: true },
      });
    });

    it('keeps the names of the player found by CURP and stores none of the typed ones', async () => {
      const first = await propose(entryA, newPlayer(CURP, { firstName: 'Primero', lastName: 'Titular' }));
      const tournament = await createTournament();
      const otherEntry = await register(teamB, tournament);

      const second = await send(
        'post',
        rosterOf(otherEntry, tournament),
        newPlayer(CURP, { firstName: 'Tecleado', lastName: 'Distinto' }),
        otherManager,
      );

      expect(second.status).toBe(201);
      const stored = await playerModel.find().lean().exec();
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({ firstName: 'Primero', lastName: 'Titular', revision: 1 });
      expect(String(stored[0]?._id)).toBe((first.body as { playerId: string }).playerId);
      const everything = JSON.stringify([
        stored,
        await auditLogModel.find().lean().exec(),
        await rosterModel.find().lean().exec(),
      ]);
      expect(everything).not.toMatch(/Tecleado|Distinto/i);
      expect(second.text).not.toMatch(/Tecleado|Distinto/i);
    });

    it('accepts ids written in uppercase and stores them canonical', async () => {
      const playerId = await createPlayer();
      const path = `${under(leagueA.toUpperCase(), 'tournaments')}/${tournamentId.toUpperCase()}/team-entries/${entryA.toUpperCase()}/roster-entries`;

      const response = await send('post', path, existing(playerId.toUpperCase()), manager);

      expect(response.status).toBe(201);
      const stored = await rosterModel.findOne().lean().exec();
      expect([String(stored?.leagueId), String(stored?.teamEntryId), String(stored?.playerId)]).toEqual([
        leagueA,
        entryA,
        playerId,
      ]);
    });

    it('answers 403 to a manager of another team who writes the ids in uppercase', async () => {
      const path = `${under(leagueA, 'tournaments')}/${tournamentId.toUpperCase()}/team-entries/${entryA.toUpperCase()}/roster-entries`;

      const response = await send('post', path, existing(await createPlayer()), otherManager);

      expect(response.status).toBe(403);
      expect(await rosterModel.countDocuments().exec()).toBe(0);
    });

    it('leaves no player, CURP or success audit when the entry cannot be stored after they were written', async () => {
      const spy = jest
        .spyOn(app.get(RostersRepository), 'createProposed')
        .mockRejectedValueOnce(new Error('fake storage failure'));
      await auditLogModel.collection.deleteMany({});

      try {
        const response = await propose(entryA, newPlayer(CURP));

        expect(response.status).toBe(500);
        expect(spy).toHaveBeenCalledTimes(1);
        expect(await playerModel.countDocuments().exec()).toBe(0);
        expect(await identityModel.countDocuments().exec()).toBe(0);
        expect(await rosterModel.countDocuments().exec()).toBe(0);
        expect(await auditLogModel.countDocuments().exec()).toBe(0);
      } finally {
        spy.mockRestore();
      }
    });

    it('rolls back the new player and its CURP when a rule rejects the proposal', async () => {
      await propose(entryA, existing(await createPlayer(), 7));
      await auditLogModel.collection.deleteMany({});

      const response = await propose(entryA, newPlayer(CURP));

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'ROSTER_NUMBER_TAKEN' });
      expect(await playerModel.countDocuments().exec()).toBe(1);
      expect(await identityModel.countDocuments().exec()).toBe(0);
      // Only the rejected attempt with a CURP is on record, written after the rollback.
      const audit = await auditLogModel.find().lean().exec();
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({
        action: 'rosterEntry.proposalRejected',
        entityType: 'teamEntry',
        reason: 'rosterNumberTaken',
      });
      expect([audit[0]?.actorId, audit[0]?.organizationId, audit[0]?.entityId].map(String)).toEqual([
        manager.id,
        leagueA,
        entryA,
      ]);
      expect(JSON.stringify(audit)).not.toContain(CURP);
    });

    it('lets two proposals of a team share a number once one of them is no longer active', async () => {
      const first = await propose(entryA, existing(await createPlayer(), 7));
      await rosterModel.updateOne(
        { _id: idOf(first.body as unknown) },
        { $set: { status: 'rejected', active: false } },
      );

      const response = await propose(entryA, existing(await createPlayer(), 7));

      expect(response.status).toBe(201);
    });
  });

  describe('rules', () => {
    it('answers a manager of another team only "already registered", and the board the entry', async () => {
      const playerId = await createPlayer();
      await propose(entryA, existing(playerId));

      const forManager = await propose(entryB, existing(playerId, 8), otherManager);
      const forBoard = await propose(entryB, existing(playerId, 8), board);

      expect(forManager.status).toBe(409);
      expect(forManager.body).toStrictEqual({ code: 'ROSTER_PLAYER_ALREADY_REGISTERED' });
      expect(forBoard.status).toBe(409);
      expect(forBoard.body).toStrictEqual({
        code: 'ROSTER_PLAYER_ALREADY_REGISTERED',
        details: { teamEntryId: entryA },
      });
    });

    it('answers 409 ROSTER_PLAYER_ALREADY_REGISTERED for the same new CURP on another team', async () => {
      await propose(entryA, newPlayer(CURP));

      const response = await propose(entryB, newPlayer(CURP), otherManager);

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'ROSTER_PLAYER_ALREADY_REGISTERED' });
      expect(await playerModel.countDocuments().exec()).toBe(1);
    });

    it('answers 409 ROSTER_TRANSFER_LIMIT_REACHED for a released player on another team with transfersPerPlayer 0', async () => {
      const playerId = await createPlayer();
      await propose(entryA, existing(playerId));
      await release(playerId);

      const response = await propose(entryB, existing(playerId), otherManager);
      const back = await propose(entryA, existing(playerId));

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'ROSTER_TRANSFER_LIMIT_REACHED' });
      expect(back.status).toBe(201);
    });

    it('allows the change of team when transfersPerPlayer is 1', async () => {
      const playerId = await createPlayer();
      await changeSettings(tournamentId, { transfersPerPlayer: 1 });
      await propose(entryA, existing(playerId));
      await release(playerId);

      const response = await propose(entryB, existing(playerId), otherManager);

      expect(response.status).toBe(201);
    });

    it('answers 409 ROSTER_ONE_CATEGORY_PER_SEASON when the tournament allows one category per season', async () => {
      const playerId = await createPlayer();
      const other = await createTournament();
      const otherEntry = await register(teamA, other);
      await send('post', rosterOf(otherEntry, other), existing(playerId), manager);

      const allowed = await propose(entryA, existing(playerId));
      await release(playerId, tournamentId);
      await changeSettings(tournamentId, { oneCategoryPerSeason: true });
      const rejected = await propose(entryA, existing(playerId));

      expect(allowed.status).toBe(201);
      expect(rejected.status).toBe(409);
      expect(rejected.body).toStrictEqual({ code: 'ROSTER_ONE_CATEGORY_PER_SEASON' });
    });

    it('answers 409 TOURNAMENT_CLOSED for a cancelled tournament', async () => {
      await send('patch', `${under(leagueA, 'tournaments')}/${tournamentId}/status`, { status: 'cancelled' });

      const response = await propose(entryA, existing(await createPlayer()));

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_CLOSED' });
    });

    it.each([
      ['a minor', newPlayer(MINOR_CURP), 'PLAYER_CURP_MINOR'],
      ['an invalid CURP', newPlayer(`${CURP.slice(0, 17)}0`), 'PLAYER_CURP_INVALID'],
      ['a CURP without the notice', newPlayer(CURP, { noticeAccepted: false }), 'PLAYER_NOTICE_NOT_ACCEPTED'],
      ['a number above 99', { ...newPlayer(), number: 100 }, 'ROSTER_NUMBER_INVALID'],
    ])('answers 400 for %s and stores nothing', async (_case, payload, code) => {
      const response = await propose(entryA, payload);

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code });
      expect(await playerModel.countDocuments().exec()).toBe(0);
      expect(await rosterModel.countDocuments().exec()).toBe(0);
    });
  });

  describe('validation', () => {
    it.each([
      ['both players', { ...newPlayer(), playerId: MISSING_ID }],
      ['no player', { number: 7, positions: [] }],
    ])('answers 400 VALIDATION_FAILED exactlyOneOf for %s', async (_case, payload) => {
      const response = await propose(entryA, payload);

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toEqual({
        fields: [
          { field: 'playerId', constraints: ['exactlyOneOf'] },
          { field: 'newPlayer', constraints: ['exactlyOneOf'] },
        ],
      });
    });

    it.each([
      [{ positions: ['goalkeeper'] }, 'positions'],
      [{ number: '7' }, 'number'],
      [{ playerId: { $ne: null } }, 'playerId'],
      [{ status: 'approved' }, 'status'],
      [{ active: false }, 'active'],
      [{ leagueId: MISSING_ID }, 'leagueId'],
      [{ proposedBy: MISSING_ID }, 'proposedBy'],
      [{ teamEntryId: MISSING_ID }, 'teamEntryId'],
      [{ revision: 5 }, 'revision'],
    ])('answers 400 VALIDATION_FAILED for %j', async (overrides, field) => {
      const response = await propose(entryA, { ...existing(MISSING_ID), ...overrides });

      expect(response.status).toBe(400);
      expect(expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details).toMatchObject({
        fields: [expect.objectContaining({ field })],
      });
    });

    it.each([['leagueId'], ['rosterRevision'], ['revision']])(
      'answers 400 VALIDATION_FAILED for a new player with %s, storing nothing',
      async (field) => {
        const response = await propose(
          entryA,
          newPlayer(undefined, { [field]: field === 'leagueId' ? MISSING_ID : 9 }),
        );

        expect(response.status).toBe(400);
        expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
        expect(await playerModel.countDocuments().exec()).toBe(0);
      },
    );

    it('answers 404 PLAYER_NOT_FOUND for a player of another league', async () => {
      const playerOfB = (await app.get(PlayersService).create(leagueB, buildPlayerInput(), SYSTEM_CONTEXT)).id;

      const response = await propose(entryA, existing(playerOfB));

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'PLAYER_NOT_FOUND' });
    });
  });

  describe('access', () => {
    it('answers 401 without a session', async () => {
      const post = await send('post', rosterOf(entryA), existing(MISSING_ID), null);
      const get = await send('get', rosterOf(entryA), undefined, null);

      expect([post.status, get.status]).toEqual([401, 401]);
    });

    it('answers 403 to a manager of another team on both routes (IDOR between teams)', async () => {
      const post = await propose(entryA, existing(await createPlayer()), otherManager);
      const get = await send('get', rosterOf(entryA), undefined, otherManager);

      expect([post.status, get.status]).toEqual([403, 403]);
      expectErrorBody(post.body as unknown, 'FORBIDDEN');
      expect(await rosterModel.countDocuments().exec()).toBe(0);
    });

    it('answers 403 to a scorer who proposes, but lets the scorer read', async () => {
      const post = await propose(entryA, existing(await createPlayer()), scorer);
      const get = await send('get', rosterOf(entryA), undefined, scorer);

      expect([post.status, get.status]).toEqual([403, 200]);
    });

    it('answers 403 to the board of another league', async () => {
      const post = await propose(entryA, existing(MISSING_ID), boardOfB);

      expect(post.status).toBe(403);
    });

    it('answers 404 TEAM_ENTRY_NOT_FOUND to a team entry of another league reached through this league', async () => {
      const seasonB = await send('post', under(leagueB, 'seasons'), { year: 2026 }, boardOfB);
      const categoryB = await send('post', under(leagueB, 'categories'), buildCategoryInput(), boardOfB);
      const tournamentB = await createTournament(
        { seasonId: idOf(seasonB.body as unknown), categoryId: idOf(categoryB.body as unknown) },
        leagueB,
        boardOfB,
      );
      const entryOfB = await register(await createTeam(leagueB, boardOfB), tournamentB, leagueB, boardOfB);

      const sameTournament = await propose(entryOfB, existing(MISSING_ID), board);
      const throughB = await send('post', rosterOf(entryOfB, tournamentB), existing(MISSING_ID), board);
      const read = await send('get', rosterOf(entryOfB), undefined, board);

      expect(sameTournament.status).toBe(404);
      expect(sameTournament.body).toStrictEqual({ code: 'TEAM_ENTRY_NOT_FOUND' });
      expect(throughB.status).toBe(404);
      expect(throughB.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
      expect(read.status).toBe(404);
    });
  });

  describe('read', () => {
    it('lists the roster by number with the player, whether it has a CURP, and pages', async () => {
      await propose(entryA, { ...newPlayer(CURP), number: 23 });
      await propose(entryA, existing(await createPlayer(), 4));
      await propose(entryB, existing(await createPlayer(), 1), otherManager);

      const first = await send('get', `${rosterOf(entryA)}?page=1&limit=1`, undefined, manager);
      const all = await send('get', rosterOf(entryA), undefined, manager);

      expect(first.status).toBe(200);
      expect(first.headers['cache-control']).toBe('no-store');
      expect(first.body).toMatchObject({ total: 2, page: 1, limit: 1 });
      expect(
        itemsOf(all.body as unknown).map((item) => [item.number, (item.player as { hasCurp: boolean }).hasCurp]),
      ).toEqual([
        [4, false],
        [23, true],
      ]);
      expect(all.text).not.toMatch(ANY_CURP);
    });
  });

  describe('CURP privacy', () => {
    it('answers a taken number the same whether the typed CURP is of a player on the tournament or unknown', async () => {
      const holder = await propose(entryB, newPlayer(CURP, { firstName: 'Titular' }), board);
      await propose(entryA, existing(await createPlayer(), 7));

      const known = await propose(entryA, newPlayer(CURP));
      const unknown = await propose(entryA, newPlayer(OTHER_CURP));

      expect(holder.status).toBe(201);
      expect([known.status, unknown.status]).toEqual([409, 409]);
      expect(known.body).toStrictEqual({ code: 'ROSTER_NUMBER_TAKEN' });
      expect(unknown.body).toStrictEqual(known.body);
      expect(await playerModel.countDocuments().exec()).toBe(2);
    });

    it('records each rejected proposal with a CURP, with the code and never the CURP', async () => {
      await propose(entryB, newPlayer(CURP), board);
      await auditLogModel.collection.deleteMany({});

      const response = await propose(entryA, newPlayer(CURP, {}), manager);

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'ROSTER_PLAYER_ALREADY_REGISTERED' });
      const audit = await auditLogModel.find().lean().exec();
      expect(audit.map(({ action, reason }) => [action, reason])).toEqual([
        ['rosterEntry.proposalRejected', 'rosterPlayerAlreadyRegistered'],
      ]);
      expect(String(audit[0]?.actorId)).toBe(manager.id);
      expect(JSON.stringify(audit)).not.toContain(CURP);
    });

    it('answers 403, not 409, to a manager on the player it linked by CURP', async () => {
      await propose(entryB, newPlayer(CURP, { firstName: 'Titular', lastName: 'Real' }), board);
      const tournament = await createTournament();
      const otherEntry = await register(teamA, tournament);
      const linked = await send('post', rosterOf(otherEntry, tournament), newPlayer(CURP), manager);
      const stored = await rosterModel
        .findOne({ teamEntryId: new Types.ObjectId(otherEntry) })
        .lean()
        .exec();
      const hiddenId = String(stored?.playerId);
      const foreignId = await createPlayer();

      const onHidden = await send(
        'put',
        `${under(leagueA, 'players')}/${hiddenId}/identity`,
        { curp: OTHER_CURP, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true },
        manager,
      );
      const onForeign = await send(
        'put',
        `${under(leagueA, 'players')}/${foreignId}/identity`,
        { curp: OTHER_CURP, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true },
        manager,
      );

      expect(linked.status).toBe(201);
      expect(stored?.linkedByCurp).toBe(true);
      expect(onHidden.status).toBe(403);
      expect(onHidden.body).toStrictEqual(onForeign.body);
      expect(expectErrorBody(onHidden.body as unknown, 'FORBIDDEN')).toBeDefined();
    });

    it('records a manager who proposes by id a player already on the tournament, as a possible probe', async () => {
      const playerId = await createPlayer();
      await propose(entryB, existing(playerId, 3), board);
      await auditLogModel.collection.deleteMany({});

      const response = await propose(entryA, existing(playerId, 4), manager);

      expect(response.status).toBe(409);
      const audit = await auditLogModel.find().lean().exec();
      expect(audit.map(({ action, reason }) => [action, reason])).toEqual([
        ['rosterEntry.proposalRejected', 'rosterPlayerAlreadyRegistered'],
      ]);
    });

    it('records a manager who saves a CURP another player has, never the CURP', async () => {
      await propose(entryB, newPlayer(CURP), board);
      const playerId = ((await propose(entryA, newPlayer(undefined, {}), manager)).body as { playerId: string })
        .playerId;
      await auditLogModel.collection.deleteMany({});

      const response = await send(
        'put',
        `${under(leagueA, 'players')}/${playerId}/identity`,
        { curp: CURP, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true },
        manager,
      );

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'PLAYER_CURP_TAKEN' });
      const audit = await auditLogModel.find().lean().exec();
      expect(audit.map(({ action, reason }) => [action, reason])).toEqual([
        ['playerIdentity.setRejected', 'playerCurpTaken'],
      ]);
      expect([audit[0]?.actorId, audit[0]?.entityId].map(String)).toEqual([manager.id, playerId]);
      expect(JSON.stringify(audit)).not.toContain(CURP);
    });
  });

  describe('identity by a manager', () => {
    function identityOf(playerId: string): string {
      return `${under(leagueA, 'players')}/${playerId}/identity`;
    }

    function curpBody(curp: string, overrides: object = {}): object {
      return { curp, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true, ...overrides };
    }

    it('lets the manager save the first CURP of a player on its roster, answered masked', async () => {
      const playerId = idOf({ id: ((await propose(entryA, newPlayer())).body as { playerId: string }).playerId });

      const response = await send('put', identityOf(playerId), curpBody(CURP), manager);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ hasCurp: true, curpMasked: `${'•'.repeat(14)}${CURP.slice(-4)}` });
      expect(response.text).not.toContain(CURP);
    });

    it('answers 409 PLAYER_CURP_ALREADY_SET to a second save and 403 to a correction', async () => {
      const playerId = ((await propose(entryA, newPlayer(CURP))).body as { playerId: string }).playerId;

      const again = await send('put', identityOf(playerId), curpBody(OTHER_CURP), manager);
      const correction = await send('put', identityOf(playerId), curpBody(OTHER_CURP, { replace: true }), manager);

      expect(again.status).toBe(409);
      expect(again.body).toStrictEqual({ code: 'PLAYER_CURP_ALREADY_SET' });
      expect(correction.status).toBe(403);
    });

    it('answers 403 to a manager whose teams do not have the player, and to the manager of a released one', async () => {
      const playerId = ((await propose(entryA, newPlayer())).body as { playerId: string }).playerId;

      const other = await send('put', identityOf(playerId), curpBody(CURP), otherManager);
      await release(playerId);
      const released = await send('put', identityOf(playerId), curpBody(CURP), manager);

      expect([other.status, released.status]).toEqual([403, 403]);
      expect(await identityModel.countDocuments().exec()).toBe(0);
    });

    it('answers 403 to the manager of a player whose only entry was rejected', async () => {
      const playerId = ((await propose(entryA, newPlayer())).body as { playerId: string }).playerId;
      await rosterModel.updateMany({}, { $set: { status: 'rejected', active: false } }).exec();

      const response = await send('put', identityOf(playerId), curpBody(CURP), manager);

      expect(response.status).toBe(403);
      expect(await identityModel.countDocuments().exec()).toBe(0);
    });

    it('answers 403 to a manager of another team who writes the player id in uppercase', async () => {
      const playerId = ((await propose(entryA, newPlayer())).body as { playerId: string }).playerId;

      const response = await send('put', identityOf(playerId.toUpperCase()), curpBody(CURP), otherManager);

      expect(response.status).toBe(403);
      expect(await identityModel.countDocuments().exec()).toBe(0);
    });

    it.each([
      ['a minor', MINOR_CURP, {}, 'PLAYER_CURP_MINOR'],
      ['a CURP without the notice', CURP, { noticeAccepted: false }, 'PLAYER_NOTICE_NOT_ACCEPTED'],
      ['an old notice version', CURP, { noticeVersion: 'fake-old-version' }, 'PLAYER_NOTICE_NOT_ACCEPTED'],
    ])('answers 400 to the manager for %s and stores nothing', async (_case, curp, overrides, code) => {
      const playerId = ((await propose(entryA, newPlayer())).body as { playerId: string }).playerId;

      const response = await send('put', identityOf(playerId), curpBody(curp, overrides), manager);

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({ code });
      expect(await identityModel.countDocuments().exec()).toBe(0);
    });

    it('still answers 403 to a manager on the read of the identity', async () => {
      const playerId = ((await propose(entryA, newPlayer(CURP))).body as { playerId: string }).playerId;

      const response = await send('get', identityOf(playerId), undefined, manager);

      expect(response.status).toBe(403);
    });
  });

  it('writes no rejection, release or CURP exception reason to the logs or the audit log', async () => {
    const exception = 'Fake exception text: paperwork pending';
    const rejection = 'Fake rejection text: form unsigned';
    const release = 'Fake release text: moved away';
    const approved = idOf((await propose(entryA, existing(await createPlayer(), 1))).body as unknown);
    const rejected = idOf((await propose(entryA, existing(await createPlayer(), 2))).body as unknown);
    lines.length = 0;

    const responses = [
      await send('patch', `${rosterOf(entryA)}/${approved}/status`, {
        status: 'approved',
        revision: 1,
        curpExceptionReason: exception,
      }),
      await send('patch', `${rosterOf(entryA)}/${rejected}/status`, {
        status: 'rejected',
        revision: 1,
        reason: rejection,
      }),
      await send('patch', `${rosterOf(entryA)}/${approved}/status`, {
        status: 'released',
        revision: 2,
        reason: release,
      }),
    ];
    await flushLogs();

    expect(responses.map(({ status }) => status)).toEqual([200, 200, 200]);
    expect(lines.join('\n')).toContain('roster-entries');
    expect(lines.join('\n')).not.toMatch(/Fake exception text|Fake rejection text|Fake release text/);
    const audit = JSON.stringify(await auditLogModel.find().lean().exec());
    expect(audit).not.toMatch(/Fake exception text|Fake rejection text|Fake release text/);
  });

  it('writes no CURP to the logs, the audit log or an error, whatever the answer', async () => {
    lines.length = 0;

    const statuses = [
      await propose(entryA, newPlayer(CURP)),
      await propose(entryB, newPlayer(CURP), otherManager),
      await propose(entryB, newPlayer(CURP), board),
      await propose(entryA, newPlayer(MINOR_CURP)),
      await propose(entryA, newPlayer(`${CURP}0`)),
      await propose(entryA, { ...newPlayer(CURP), playerId: MISSING_ID }),
    ].map(({ status, text }) => {
      expect(text).not.toMatch(ANY_CURP);
      return status;
    });
    await flushLogs();

    expect(statuses).toEqual([201, 409, 409, 400, 400, 400]);
    expect(lines.join('\n')).toContain('roster-entries');
    expect(lines.join('\n')).not.toMatch(ANY_CURP);
    const audit = await auditLogModel.find().lean().exec();
    expect(JSON.stringify(audit)).not.toMatch(ANY_CURP);
    const stored = await identityModel.findOne().lean().exec();
    expect(JSON.stringify(audit)).not.toContain(String(stored?.curpHash));
  });
});
