import { CURP_NOTICE_VERSION, LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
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
import type { UserRecord } from '../../src/core/users/users.types';
import { Category } from '../../src/modules/categories/schemas/category.schema';
import { PlayerIdentity } from '../../src/modules/players/identity/schemas/player-identity.schema';
import { PlayersService } from '../../src/modules/players/players.service';
import { Player } from '../../src/modules/players/schemas/player.schema';
import { RosterEntry } from '../../src/modules/rosters/schemas/roster-entry.schema';
import { Season } from '../../src/modules/seasons/schemas/season.schema';
import { TeamEntry } from '../../src/modules/team-entries/schemas/team-entry.schema';
import { Team } from '../../src/modules/teams/schemas/team.schema';
import { Tournament } from '../../src/modules/tournaments/schemas/tournament.schema';
import { TournamentsService } from '../../src/modules/tournaments/tournaments.service';
import { buildCategoryInput } from '../builders/category.builder';
import { buildSyntheticCurp } from '../builders/curp.builder';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildPlayerInput } from '../builders/player.builder';
import { buildTeamInput } from '../builders/team.builder';
import { buildTournamentInput, type TournamentReferences } from '../builders/tournament.builder';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';
import { UNTHROTTLED } from '../helpers/unthrottled';

const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
const CURP = buildSyntheticCurp({ birthDate: '900615' });
const OTHER_CURP = buildSyntheticCurp({ birthDate: '910615' });
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };
const REJECTION = 'Fake reason: the player did not sign the form';
const EXCEPTION = 'Fake reason: document in process';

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

describe('Roster decisions (e2e)', () => {
  let app: NestExpressApplication;
  let rosterModel: Model<RosterEntry>;
  let tournamentModel: Model<Tournament>;
  let auditLogModel: Model<AuditLog>;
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

  function statusOf(entry: string, id: string, tournament = tournamentId): string {
    return `${rosterOf(entry, tournament)}/${id}/status`;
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

  async function createTournament(): Promise<string> {
    const response = await send('post', under(leagueA, 'tournaments'), buildTournamentInput(references));
    expect(response.status).toBe(201);
    return idOf(response.body as unknown);
  }

  async function createTeam(): Promise<string> {
    const response = await send('post', under(leagueA, 'teams'), buildTeamInput());
    expect(response.status).toBe(201);
    return idOf(response.body as unknown);
  }

  async function register(team: string, tournament = tournamentId): Promise<string> {
    const response = await send('post', `${under(leagueA, 'tournaments')}/${tournament}/team-entries`, {
      teamId: team,
    });
    expect(response.status).toBe(201);
    return idOf(response.body as unknown);
  }

  async function createPlayer(): Promise<string> {
    return (await app.get(PlayersService).create(leagueA, buildPlayerInput(), SYSTEM_CONTEXT)).id;
  }

  /** Proposes a player (the board by default) and answers the new entry's id. */
  async function propose(
    entry: string,
    payload: object,
    user: UserRecord = board,
    tournament = tournamentId,
  ): Promise<{ id: string; playerId: string | null }> {
    const response = await send('post', rosterOf(entry, tournament), payload, user);
    expect(response.status).toBe(201);
    const body = response.body as { id: string; playerId: string | null };
    return { id: body.id, playerId: body.playerId };
  }

  function existing(playerId: string, number = 7): object {
    return { playerId, number, positions: [] };
  }

  function withCurp(curp: string, number = 7): object {
    return {
      newPlayer: {
        firstName: 'Jugador',
        lastName: 'Decidido',
        curp,
        noticeVersion: CURP_NOTICE_VERSION,
        noticeAccepted: true,
      },
      number,
      positions: [],
    };
  }

  /** Sends and checks the status, for the steps that set a test up. */
  async function sendOk(method: 'patch' | 'post', path: string, payload: object, status = 200): Promise<void> {
    const response = await send(method, path, payload);
    expect(response.status).toBe(status);
  }

  const APPROVE = { status: 'approved', revision: 1 } as const;
  const REJECT = { status: 'rejected', revision: 1, reason: REJECTION } as const;

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED }, providers: [UNTHROTTLED] });
    rosterModel = app.get<Model<RosterEntry>>(getModelToken(RosterEntry.name));
    tournamentModel = app.get<Model<Tournament>>(getModelToken(Tournament.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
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
      app.get<Model<Player>>(getModelToken(Player.name)).deleteMany({}),
      app.get<Model<PlayerIdentity>>(getModelToken(PlayerIdentity.name)).deleteMany({}),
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

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('approve', () => {
    it('approves a proposed player with a CURP and records it', async () => {
      const { id } = await propose(entryA, withCurp(CURP), manager);

      const response = await send('patch', statusOf(entryA, id), APPROVE);

      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.body).toMatchObject({
        id,
        status: 'approved',
        active: true,
        revision: 2,
        rejectionReason: null,
        curpExceptionReason: null,
        player: { hasCurp: true },
      });
      expect(typeof (response.body as { resolvedAt: unknown }).resolvedAt).toBe('string');
      const audit = await auditLogModel.find({ action: 'rosterEntry.approved' }).lean().exec();
      expect(audit).toHaveLength(1);
      expect(audit[0]).toMatchObject({ reason: 'withCurp', changedFields: ['status', 'from'] });
      expect(String(audit[0]?.actorId)).toBe(board.id);
      expect(JSON.stringify(audit)).not.toContain(CURP);
    });

    it('answers 409 ROSTER_CURP_REQUIRED for a player without a CURP, and approves it with an exception', async () => {
      const { id } = await propose(entryA, existing(await createPlayer()), manager);

      const refused = await send('patch', statusOf(entryA, id), APPROVE);
      const approved = await send('patch', statusOf(entryA, id), { ...APPROVE, curpExceptionReason: ` ${EXCEPTION} ` });
      const forManager = await send('get', rosterOf(entryA), undefined, manager);
      const forBoard = await send('get', rosterOf(entryA));

      expect(refused.status).toBe(409);
      expect(refused.body).toStrictEqual({ code: 'ROSTER_CURP_REQUIRED' });
      expect(approved.status).toBe(200);
      expect(approved.body).toMatchObject({ status: 'approved', curpExceptionReason: EXCEPTION });
      expect(itemsOf(forManager.body as unknown)[0]).toMatchObject({ status: 'approved', curpExceptionReason: null });
      expect(forManager.text).not.toContain(EXCEPTION);
      expect(itemsOf(forBoard.body as unknown)[0]).toMatchObject({ curpExceptionReason: EXCEPTION });
      const audit = await auditLogModel.findOne({ action: 'rosterEntry.approved' }).lean().exec();
      expect(audit).toMatchObject({
        reason: 'curpException',
        changedFields: ['status', 'from', 'curpExceptionReason'],
      });
      expect(JSON.stringify(audit)).not.toContain(EXCEPTION);
    });

    it('answers 409 ROSTER_ENTRY_REVISION_CONFLICT to an older revision and ROSTER_STATUS_TRANSITION_INVALID to a second decision', async () => {
      const { id } = await propose(entryA, withCurp(CURP));
      await sendOk('patch', statusOf(entryA, id), APPROVE);

      const stale = await send('patch', statusOf(entryA, id), REJECT);
      const again = await send('patch', statusOf(entryA, id), { ...REJECT, revision: 2 });

      expect(stale.status).toBe(409);
      expect(stale.body).toStrictEqual({ code: 'ROSTER_ENTRY_REVISION_CONFLICT' });
      expect(again.status).toBe(409);
      expect(again.body).toStrictEqual({ code: 'ROSTER_STATUS_TRANSITION_INVALID' });
    });

    it('answers 409 TOURNAMENT_CLOSED in a finished tournament and changes nothing', async () => {
      const { id } = await propose(entryA, withCurp(CURP));
      await tournamentModel.updateOne({ _id: tournamentId }, { $set: { status: 'finished' } }).exec();

      const response = await send('patch', statusOf(entryA, id), APPROVE);

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_CLOSED' });
      expect(await rosterModel.countDocuments({ status: 'proposed' })).toBe(1);
    });

    it('answers 409 ROSTER_NUMBER_TAKEN when another approved player of the team has the number', async () => {
      const first = await propose(entryA, withCurp(CURP, 9));
      const second = await propose(entryA, withCurp(OTHER_CURP, 10));
      await sendOk('patch', statusOf(entryA, first.id), APPROVE);
      // Proposals never share an active number; a stored pair can only come from data written before.
      await rosterModel.updateOne({ _id: second.id }, { $set: { number: 9 } }).exec();

      const response = await send('patch', statusOf(entryA, second.id), APPROVE);

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'ROSTER_NUMBER_TAKEN' });
    });

    it('lets only one of two concurrent approvals of the same number on one team win', async () => {
      const first = await propose(entryA, withCurp(CURP, 9));
      const second = await propose(entryA, withCurp(OTHER_CURP, 10));
      await rosterModel.updateOne({ _id: second.id }, { $set: { number: 9 } }).exec();

      const responses = await Promise.all([
        send('patch', statusOf(entryA, first.id), APPROVE),
        send('patch', statusOf(entryA, second.id), APPROVE),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(responses.find(({ status }) => status === 409)?.body).toStrictEqual({ code: 'ROSTER_NUMBER_TAKEN' });
      expect(await rosterModel.countDocuments({ status: 'approved', number: 9 })).toBe(1);
    });

    it('serializes approvals through the tournament lock: the one that waited retries and sees the other', async () => {
      const first = await propose(entryA, withCurp(CURP, 9));
      const second = await propose(entryA, withCurp(OTHER_CURP, 10));
      await rosterModel.updateOne({ _id: second.id }, { $set: { number: 9 } }).exec();
      const tournaments = app.get(TournamentsService);
      const original = tournaments.lockOpenTournament.bind(tournaments);
      let calls = 0;
      jest.spyOn(tournaments, 'lockOpenTournament').mockImplementation(async (leagueId, id, session) => {
        calls += 1;
        if (calls === 1) await sendOk('patch', statusOf(entryA, second.id), APPROVE);
        return original(leagueId, id, session);
      });

      const response = await send('patch', statusOf(entryA, first.id), APPROVE);

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'ROSTER_NUMBER_TAKEN' });
    });

    it('checks the one category rule again: a player active in another tournament of the season is refused', async () => {
      const playerId = await createPlayer();
      const other = await createTournament();
      const otherEntry = await register(teamA, other);
      const { id } = await propose(entryA, existing(playerId));
      await propose(otherEntry, existing(playerId), board, other);
      await sendOk('patch', `${under(leagueA, 'tournaments')}/${tournamentId}/settings`, {
        changes: { oneCategoryPerSeason: true },
        reason: 'Fake reason: agreed by the board',
      });

      const response = await send('patch', statusOf(entryA, id), { ...APPROVE, curpExceptionReason: EXCEPTION });

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'ROSTER_ONE_CATEGORY_PER_SEASON' });
    });
  });

  describe('reject', () => {
    it('rejects with the reason for the team, frees the player and records it without the text', async () => {
      const playerId = await createPlayer();
      const { id } = await propose(entryA, existing(playerId), manager);

      const response = await send('patch', statusOf(entryA, id), { ...REJECT, reason: `  ${REJECTION}  ` });
      const forManager = await send('get', rosterOf(entryA), undefined, manager);
      const elsewhere = await send('post', rosterOf(entryB), existing(playerId), otherManager);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ status: 'rejected', active: false, rejectionReason: REJECTION });
      expect(itemsOf(forManager.body as unknown)[0]).toMatchObject({ status: 'rejected', rejectionReason: REJECTION });
      expect(elsewhere.status).toBe(201);
      const audit = await auditLogModel.findOne({ action: 'rosterEntry.rejected' }).lean().exec();
      expect(audit).toMatchObject({ entityType: 'rosterEntry', changedFields: ['status', 'reason'] });
      expect(JSON.stringify(audit)).not.toContain('sign the form');
    });

    it.each([
      [{ status: 'rejected', revision: 1 }, 'reason'],
      [{ status: 'rejected', revision: 1, reason: '   ' }, 'reason'],
      [{ status: 'rejected', revision: 1, reason: 'x'.repeat(301) }, 'reason'],
      [{ status: 'approved', revision: 1, reason: 'Fake' }, 'reason'],
      [{ status: 'proposed', revision: 1 }, 'status'],
      [{ status: 'released', revision: 1 }, 'reason'],
      [{ status: 'approved', revision: 0 }, 'revision'],
      [{ status: 'approved', revision: 1, resolvedBy: 'x' }, 'resolvedBy'],
    ])('answers 400 VALIDATION_FAILED for %j', async (body, field) => {
      const { id } = await propose(entryA, withCurp(CURP));

      const response = await send('patch', statusOf(entryA, id), body);

      expect(response.status).toBe(400);
      const details = expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details as {
        fields: { field: string }[];
      };
      expect(details.fields.map((item) => item.field)).toContain(field);
    });
  });

  describe('access', () => {
    it('answers 401 without a session and 403 to a manager, a scorer and the board of another league', async () => {
      const { id } = await propose(entryA, withCurp(CURP), manager);
      const path = statusOf(entryA, id);

      const statuses = [
        (await send('patch', path, APPROVE, null)).status,
        (await send('patch', path, APPROVE, manager)).status,
        (await send('patch', path, APPROVE, scorer)).status,
        (await send('patch', path, APPROVE, boardOfB)).status,
      ];

      expect(statuses).toEqual([401, 403, 403, 403]);
      expect(await rosterModel.countDocuments({ status: 'proposed' })).toBe(1);
    });

    it('answers 404 for an entry of another team entry, another league or that does not exist', async () => {
      const { id } = await propose(entryA, withCurp(CURP));
      const missing = new Types.ObjectId().toHexString();

      const otherTeam = await send('patch', statusOf(entryB, id), APPROVE);
      const notThere = await send('patch', statusOf(entryA, missing), APPROVE);
      const otherLeague = await send(
        'patch',
        `${rosterOf(entryA, tournamentId, leagueB)}/${id}/status`,
        APPROVE,
        boardOfB,
      );

      expect(otherTeam.body).toStrictEqual({ code: 'ROSTER_ENTRY_NOT_FOUND' });
      expect(notThere.body).toStrictEqual({ code: 'ROSTER_ENTRY_NOT_FOUND' });
      expect(otherLeague.status).toBe(404);
      expect(await rosterModel.countDocuments({ status: 'proposed' })).toBe(1);
    });
  });

  describe('concurrency and edge cases', () => {
    /**
     * Makes the first lock of `tournament` by the request under test wait, after its snapshot is taken,
     * until `meanwhile` has committed; the requests `meanwhile` sends and later attempts run untouched.
     */
    function interleaveBeforeLocking(
      tournament: string,
      meanwhile: () => Promise<unknown>,
    ): { attempts: () => number } {
      const tournaments = app.get(TournamentsService);
      const original = tournaments.lockOpenTournament.bind(tournaments);
      let attempts = 0;
      let interleaving = false;
      jest.spyOn(tournaments, 'lockOpenTournament').mockImplementation(async (leagueId, id, session) => {
        if (id === tournament && !interleaving) {
          attempts += 1;
          if (attempts === 1) {
            interleaving = true;
            await meanwhile();
            interleaving = false;
          }
        }
        return original(leagueId, id, session);
      });
      return { attempts: () => attempts };
    }

    async function changeSettings(tournament: string, changes: object): Promise<void> {
      await sendOk('patch', `${under(leagueA, 'tournaments')}/${tournament}/settings`, {
        changes,
        reason: 'Fake reason: agreed by the board',
      });
    }

    it('refuses an approval when the player joined another tournament of the season while it ran (player lock)', async () => {
      const playerId = await createPlayer();
      const other = await createTournament();
      const otherEntry = await register(teamA, other);
      await changeSettings(tournamentId, { oneCategoryPerSeason: true });
      const { id } = await propose(entryA, existing(playerId));
      const guard = interleaveBeforeLocking(tournamentId, () =>
        propose(otherEntry, existing(playerId, 8), board, other),
      );

      const response = await send('patch', statusOf(entryA, id), { ...APPROVE, curpExceptionReason: EXCEPTION });

      expect(guard.attempts()).toBe(2);
      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'ROSTER_ONE_CATEGORY_PER_SEASON' });
      expect(await rosterModel.countDocuments({ _id: id, status: 'proposed' }).exec()).toBe(1);
    });

    it('answers 409 ROSTER_ENTRY_REVISION_CONFLICT to an approval when a rejection committed while it ran', async () => {
      const { id } = await propose(entryA, withCurp(CURP));
      const guard = interleaveBeforeLocking(tournamentId, () => sendOk('patch', statusOf(entryA, id), REJECT));

      const response = await send('patch', statusOf(entryA, id), APPROVE);

      expect(guard.attempts()).toBe(2);
      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'ROSTER_ENTRY_REVISION_CONFLICT' });
      expect(await rosterModel.countDocuments({ _id: id, status: 'rejected' }).exec()).toBe(1);
    });

    it('lets only one of two board members approve the same revision at once', async () => {
      const secondBoard = await memberWith(LEAGUE_ROLES.BOARD, leagueA);
      const { id } = await propose(entryA, withCurp(CURP));

      const responses = await Promise.all([
        send('patch', statusOf(entryA, id), APPROVE),
        send('patch', statusOf(entryA, id), APPROVE, secondBoard),
      ]);

      expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);
      expect(responses.find(({ status }) => status === 409)?.body).toStrictEqual({
        code: 'ROSTER_ENTRY_REVISION_CONFLICT',
      });
      expect(await auditLogModel.countDocuments({ action: 'rosterEntry.approved' }).exec()).toBe(1);
    });

    it('approves a player who changed team at the transfer limit, not counting the entry itself', async () => {
      const playerId = await createPlayer();
      await changeSettings(tournamentId, { transfersPerPlayer: 1 });
      const first = await propose(entryA, existing(playerId));
      await rosterModel.updateOne({ _id: first.id }, { $set: { status: 'released', active: false } }).exec();
      const { id } = await propose(entryB, existing(playerId));

      const response = await send('patch', statusOf(entryB, id), { ...APPROVE, curpExceptionReason: EXCEPTION });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ status: 'approved' });
    });

    it('answers 409 TOURNAMENT_CLOSED to a rejection in a cancelled tournament and changes nothing', async () => {
      const { id } = await propose(entryA, withCurp(CURP));
      await tournamentModel.updateOne({ _id: tournamentId }, { $set: { status: 'cancelled' } }).exec();

      const response = await send('patch', statusOf(entryA, id), REJECT);

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_CLOSED' });
      expect(await rosterModel.countDocuments({ status: 'proposed' }).exec()).toBe(1);
    });

    it('accepts the ids of the route in uppercase', async () => {
      const { id } = await propose(entryA, withCurp(CURP));
      const path = `${under(leagueA.toUpperCase(), 'tournaments')}/${tournamentId.toUpperCase()}/team-entries/${entryA.toUpperCase()}/roster-entries/${id.toUpperCase()}/status`;

      const response = await send('patch', path, APPROVE);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id, status: 'approved' });
    });

    it.each([
      [{ ...APPROVE, number: 99 }, 'number'],
      [{ ...APPROVE, playerId: '665f1c2e8a1b2c3d4e5f0000' }, 'playerId'],
      [{ ...APPROVE, active: false }, 'active'],
      [{ ...APPROVE, resolvedAt: '2026-01-01T00:00:00.000Z' }, 'resolvedAt'],
      [{ ...REJECT, curpExceptionReason: EXCEPTION }, 'curpExceptionReason'],
      [{ status: 'proposed', revision: 1 }, 'status'],
      [{ ...APPROVE, curpExceptionReason: 'x'.repeat(301) }, 'curpExceptionReason'],
    ])('answers 400 VALIDATION_FAILED and changes nothing for %j', async (body, field) => {
      const { id } = await propose(entryA, withCurp(CURP));

      const response = await send('patch', statusOf(entryA, id), body);

      expect(response.status).toBe(400);
      const details = expectErrorBody(response.body as unknown, 'VALIDATION_FAILED').details as {
        fields: { field: string }[];
      };
      expect(details.fields.map((item) => item.field)).toContain(field);
      expect(await rosterModel.countDocuments({ _id: id, status: 'proposed', number: 7 }).exec()).toBe(1);
    });

    it('keeps a rejected entry linked by CURP hidden from the manager, who still reads the reason', async () => {
      await propose(entryB, withCurp(CURP));
      const other = await createTournament();
      const otherEntry = await register(teamA, other);
      const linked = await propose(otherEntry, withCurp(CURP), manager, other);
      await sendOk('patch', statusOf(otherEntry, linked.id, other), REJECT);

      const forManager = await send('get', rosterOf(otherEntry, other), undefined, manager);
      const forScorer = await send('get', rosterOf(otherEntry, other), undefined, scorer);

      for (const response of [forManager, forScorer]) {
        expect(itemsOf(response.body as unknown)[0]).toMatchObject({
          playerId: null,
          player: null,
          status: 'rejected',
          rejectionReason: REJECTION,
        });
        expect(response.text).not.toContain('Decidido');
      }
    });
  });

  describe('a player linked by CURP', () => {
    it('is named to the team and its manager may act on it once the board approves', async () => {
      await propose(entryB, withCurp(CURP));
      const other = await createTournament();
      const otherEntry = await register(teamA, other);
      const linked = await propose(otherEntry, withCurp(CURP), manager, other);
      const stored = await rosterModel.findOne({ _id: linked.id }).lean().exec();
      const playerId = String(stored?.playerId);
      const identityPath = `${under(leagueA, 'players')}/${playerId}/identity`;
      const curpBody = { curp: OTHER_CURP, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true };

      const before = await send('get', rosterOf(otherEntry, other), undefined, manager);
      const touchBefore = await send('put', identityPath, curpBody, manager);
      const approved = await send('patch', statusOf(otherEntry, linked.id, other), APPROVE);
      const after = await send('get', rosterOf(otherEntry, other), undefined, manager);
      const touchAfter = await send('put', identityPath, curpBody, manager);

      expect(linked.playerId).toBeNull();
      expect(itemsOf(before.body as unknown)[0]).toMatchObject({ playerId: null, player: null });
      expect(touchBefore.status).toBe(403);
      expect(approved.status).toBe(200);
      expect(itemsOf(after.body as unknown)[0]).toMatchObject({
        playerId,
        linkedByCurp: true,
        player: { firstName: 'Jugador', hasCurp: true },
      });
      expect(touchAfter.status).toBe(409);
      expect(touchAfter.body).toStrictEqual({ code: 'PLAYER_CURP_ALREADY_SET' });
    });
  });
});
