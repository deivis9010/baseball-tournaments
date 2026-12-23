import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { PLATFORM_ROLES } from '@baseball-tournaments/contracts/core';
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
import { Category } from '../../src/modules/categories/schemas/category.schema';
import { Season } from '../../src/modules/seasons/schemas/season.schema';
import { TeamEntry } from '../../src/modules/team-entries/schemas/team-entry.schema';
import { Team } from '../../src/modules/teams/schemas/team.schema';
import { Tournament } from '../../src/modules/tournaments/schemas/tournament.schema';
import { buildCategoryInput } from '../builders/category.builder';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildTeamInput } from '../builders/team.builder';
import { buildTournamentInput, type TournamentReferences } from '../builders/tournament.builder';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';

const MISSING_ID = '665f1c2e8a1b2c3d4e5f0000';
const INVALID_ID = 'fake-id';
const CALENDAR_DATE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
/** Every test sets up its tournament and teams through the API: more requests than the default limit. */
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The `id` of a response body, failing the test when it has none. */
function idOf(body: unknown): string {
  if (!isRecord(body) || typeof body.id !== 'string') throw new Error('expected a body with an id');
  return body.id;
}

function itemsOf(body: unknown): unknown[] {
  if (!isRecord(body) || !Array.isArray(body.items)) throw new Error('expected a page body');
  return body.items as unknown[];
}

function under(organizationId: string, resource: 'tournaments' | 'seasons' | 'categories' | 'teams'): string {
  return `/api/organizations/${organizationId}/${resource}`;
}

function entriesOf(organizationId: string, tournamentId: string): string {
  return `${under(organizationId, 'tournaments')}/${tournamentId}/team-entries`;
}

interface Client {
  get(path: string): request.Test;
  post(path: string): request.Test;
  patch(path: string): request.Test;
}

describe('Team entries (e2e)', () => {
  let app: NestExpressApplication;
  let teamEntryModel: Model<TeamEntry>;
  let teamModel: Model<Team>;
  let tournamentModel: Model<Tournament>;
  let auditLogModel: Model<AuditLog>;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let organizationA: string;
  let organizationB: string;
  let referencesA: TournamentReferences;
  let referencesB: TournamentReferences;
  let boardToken: string;
  let scorerToken: string;
  let outsiderToken: string;
  let superAdminToken: string;
  let boardOfBToken: string;
  let tournamentId: string;
  let teamId: string;
  let route: string;

  function client(token: string): Client {
    const server = app.getHttpServer();
    const withToken = (test: request.Test): request.Test => test.set('Authorization', `Bearer ${token}`);
    return {
      get: (path) => withToken(request(server).get(path)),
      post: (path) => withToken(request(server).post(path)),
      patch: (path) => withToken(request(server).patch(path)),
    };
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

  async function createReferences(organizationId: string, token: string): Promise<TournamentReferences> {
    const season = await client(token).post(under(organizationId, 'seasons')).send({ year: 2026 }).expect(201);
    const category = await client(token)
      .post(under(organizationId, 'categories'))
      .send(buildCategoryInput())
      .expect(201);
    return { seasonId: idOf(season.body as unknown), categoryId: idOf(category.body as unknown) };
  }

  async function createTournament(organizationId = organizationA, token = boardToken): Promise<string> {
    const refs = organizationId === organizationA ? referencesA : referencesB;
    const response = await client(token)
      .post(under(organizationId, 'tournaments'))
      .send(buildTournamentInput(refs))
      .expect(201);
    return idOf(response.body as unknown);
  }

  async function createTeam(organizationId = organizationA, token = boardToken): Promise<string> {
    const response = await client(token)
      .post(under(organizationId, 'teams'))
      .send(buildTeamInput({ colors: { primary: '#aabbcc' } }))
      .expect(201);
    return idOf(response.body as unknown);
  }

  async function setTournamentStatus(id: string, ...statuses: string[]): Promise<void> {
    for (const status of statuses) {
      await asBoard()
        .patch(`${under(organizationA, 'tournaments')}/${id}/status`)
        .send({ status })
        .expect(200);
    }
  }

  function register(team = teamId, target = route, token = boardToken): request.Test {
    return client(token).post(target).send({ teamId: team });
  }

  async function createdAuditCount(): Promise<number> {
    return auditLogModel.countDocuments({ action: 'teamEntry.created' }).exec();
  }

  async function storedTeam(id: string): Promise<Record<string, unknown> | null> {
    return teamModel.collection.findOne({ _id: new Types.ObjectId(id) });
  }

  async function storedTournament(id: string): Promise<Record<string, unknown> | null> {
    return tournamentModel.collection.findOne({ _id: new Types.ObjectId(id) });
  }

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED } });
    teamEntryModel = app.get<Model<TeamEntry>>(getModelToken(TeamEntry.name));
    teamModel = app.get<Model<Team>>(getModelToken(Team.name));
    tournamentModel = app.get<Model<Tournament>>(getModelToken(Tournament.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
    // The 409 tests need the unique indexes; transactions need the collections to exist.
    await Promise.all(
      [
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

    organizationA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    organizationB = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    boardToken = await memberWith(LEAGUE_ROLES.BOARD, organizationA);
    scorerToken = await memberWith(LEAGUE_ROLES.SCORER, organizationA);
    boardOfBToken = await memberWith(LEAGUE_ROLES.BOARD, organizationB);
    outsiderToken = await tokenFor(await users.create(buildUserInput()));
    superAdminToken = await tokenFor(
      await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] })),
    );
    referencesA = await createReferences(organizationA, boardToken);
    referencesB = await createReferences(organizationB, boardOfBToken);
  });

  beforeEach(async () => {
    await Promise.all([teamEntryModel.deleteMany({}), teamModel.deleteMany({}), tournamentModel.deleteMany({})]);
    tournamentId = await createTournament();
    teamId = await createTeam();
    route = entriesOf(organizationA, tournamentId);
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('access control', () => {
    it.each([
      ['GET', 'list'],
      ['GET', 'one'],
      ['POST', 'list'],
    ] as const)('answers 401 UNAUTHENTICATED to %s %s without a token', async (method, kind) => {
      const server = request(app.getHttpServer());
      const target = kind === 'list' ? route : `${route}/${MISSING_ID}`;

      const response = await (method === 'GET' ? server.get(target) : server.post(target).send({ teamId }));

      expect(response.status).toBe(401);
      expect(response.body).toStrictEqual({ code: 'UNAUTHENTICATED' });
    });

    it('answers 403 FORBIDDEN to a user of no league, on reads and writes', async () => {
      const list = await client(outsiderToken).get(route);
      const write = await register(teamId, route, outsiderToken);

      expect(list.status).toBe(403);
      expect(write.status).toBe(403);
      expectErrorBody(write.body as unknown, 'FORBIDDEN');
    });

    it("answers 403 FORBIDDEN to the board of another league on this league's routes", async () => {
      const response = await register(teamId, route, boardOfBToken);

      expect(response.status).toBe(403);
      expectErrorBody(response.body as unknown, 'FORBIDDEN');
    });

    it('lets a scorer read the list but not register a team', async () => {
      await register().expect(201);

      const list = await client(scorerToken).get(route);
      const write = await register(await createTeam(), route, scorerToken);

      expect(list.status).toBe(200);
      expect(itemsOf(list.body as unknown)).toHaveLength(1);
      expect(write.status).toBe(403);
      expectErrorBody(write.body as unknown, 'FORBIDDEN');
      expect(await teamEntryModel.countDocuments().exec()).toBe(1);
    });

    it('lets a super admin register, and answers 404 ORGANIZATION_NOT_FOUND for a missing league', async () => {
      const created = await register(teamId, route, superAdminToken);
      const missing = await register(teamId, entriesOf(MISSING_ID, tournamentId), superAdminToken);

      expect(created.status).toBe(201);
      expect(missing.status).toBe(404);
      expectErrorBody(missing.body as unknown, 'ORGANIZATION_NOT_FOUND');
    });
  });

  describe('POST', () => {
    it('answers 201 with the entry and its team, joined today, and records names only in the audit log', async () => {
      const response = await register(teamId.toUpperCase());

      expect(response.status).toBe(201);
      const body = response.body as unknown;
      expect(body).toStrictEqual({
        id: expect.any(String),
        leagueId: organizationA,
        tournamentId,
        teamId,
        joinedOn: expect.stringMatching(CALENDAR_DATE),
        status: 'active',
        team: { id: teamId, name: expect.any(String), slug: expect.any(String), colors: { primary: '#aabbcc' } },
        createdAt: expect.stringMatching(ISO_DATE),
        updatedAt: expect.stringMatching(ISO_DATE),
      });
      const entries = await auditLogModel
        .find({ entityId: idOf(body) })
        .lean<Record<string, unknown>[]>()
        .exec();
      expect(entries).toEqual([
        expect.objectContaining({
          action: 'teamEntry.created',
          entityType: 'teamEntry',
          changedFields: ['tournamentId', 'teamId', 'joinedOn', 'status'],
        }),
      ]);
      expect(entries[0]).not.toHaveProperty('before');
      expect(entries[0]).not.toHaveProperty('after');
    });

    it("does not move the tournament's or the team's updatedAt", async () => {
      const tournamentBefore = await storedTournament(tournamentId);
      const teamBefore = await storedTeam(teamId);

      await register().expect(201);

      expect((await storedTournament(tournamentId))?.updatedAt).toEqual(tournamentBefore?.updatedAt);
      expect((await storedTeam(teamId))?.updatedAt).toEqual(teamBefore?.updatedAt);
    });

    it('answers 409 TEAM_ENTRY_EXISTS when the team is already registered', async () => {
      await register().expect(201);

      const response = await register();

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TEAM_ENTRY_EXISTS' });
      expect(await teamEntryModel.countDocuments().exec()).toBe(1);
    });

    it('registers the team once and answers 409 TEAM_ENTRY_EXISTS to the concurrent duplicates', async () => {
      const auditBefore = await createdAuditCount();

      const responses = await Promise.all([1, 2, 3, 4].map(() => register()));

      expect(responses.map(({ status }) => status).sort()).toEqual([201, 409, 409, 409]);
      for (const { body } of responses.filter(({ status }) => status === 409)) {
        expect(body).toStrictEqual({ code: 'TEAM_ENTRY_EXISTS' });
      }
      expect(await teamEntryModel.countDocuments().exec()).toBe(1);
      expect(await createdAuditCount()).toBe(auditBefore + 1);
    });

    it('registers different teams of one tournament at the same time', async () => {
      const others = [await createTeam(), await createTeam(), await createTeam()];

      const responses = await Promise.all(others.map((other) => register(other)));

      expect(responses.map(({ status }) => status)).toEqual([201, 201, 201]);
      expect(await teamEntryModel.countDocuments().exec()).toBe(3);
    });

    it('answers 409 TEAM_INACTIVE for a deactivated team', async () => {
      await asBoard()
        .patch(`${under(organizationA, 'teams')}/${teamId}`)
        .send({ active: false })
        .expect(200);

      const response = await register();

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TEAM_INACTIVE' });
    });

    it('registers in an active tournament', async () => {
      await setTournamentStatus(tournamentId, 'active');

      const response = await register();

      expect(response.status).toBe(201);
    });

    it.each([
      ['finished', ['active', 'finished']],
      ['cancelled', ['cancelled']],
    ])('answers 409 TOURNAMENT_CLOSED for a %s tournament', async (_status, moves) => {
      await setTournamentStatus(tournamentId, ...moves);

      const response = await register();

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_CLOSED' });
    });

    it('answers 404 TOURNAMENT_NOT_FOUND for a missing tournament or one of another league', async () => {
      const ofB = await createTournament(organizationB, boardOfBToken);

      const missing = await register(teamId, entriesOf(organizationA, MISSING_ID));
      const otherLeague = await register(teamId, entriesOf(organizationA, ofB));

      expect(missing.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
      expect(otherLeague.status).toBe(404);
      expect(otherLeague.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
    });

    it('answers 404 TEAM_NOT_FOUND for a missing team or one of another league', async () => {
      const ofB = await createTeam(organizationB, boardOfBToken);

      const missing = await register(MISSING_ID);
      const otherLeague = await register(ofB);

      expect(missing.body).toStrictEqual({ code: 'TEAM_NOT_FOUND' });
      expect(otherLeague.status).toBe(404);
      expect(otherLeague.body).toStrictEqual({ code: 'TEAM_NOT_FOUND' });
      expect(await teamEntryModel.countDocuments().exec()).toBe(0);
    });

    it.each([
      ['an invalid team id', { teamId: INVALID_ID }],
      ['no team id', {}],
      ['an unknown field', { teamId: MISSING_ID, status: 'active' }],
    ])('answers 400 VALIDATION_FAILED for %s', async (_case, body) => {
      const response = await asBoard().post(route).send(body);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });

    it('answers 400 VALIDATION_FAILED for an invalid tournament id', async () => {
      const response = await register(teamId, entriesOf(organizationA, INVALID_ID));

      expect(response.status).toBe(400);
      expect(response.body).toStrictEqual({
        code: 'VALIDATION_FAILED',
        details: { fields: [{ field: 'tournamentId', constraints: ['isMongoId'] }] },
      });
    });
  });

  describe('GET', () => {
    it('lists the entries of the tournament in registration order with their teams, paged', async () => {
      const second = await createTeam();
      await register().expect(201);
      await register(second).expect(201);
      const otherTournament = await createTournament();
      await register(teamId, entriesOf(organizationA, otherTournament)).expect(201);

      const all = await asBoard().get(route);
      const page = await asBoard().get(route).query({ page: 2, limit: 1 });

      expect(all.status).toBe(200);
      expect(all.body).toMatchObject({ total: 2, page: 1, limit: 20 });
      expect(itemsOf(all.body as unknown).map((item) => (isRecord(item) ? item.teamId : null))).toEqual([
        teamId,
        second,
      ]);
      expect(itemsOf(all.body as unknown)[0]).toMatchObject({ team: { id: teamId, colors: { primary: '#aabbcc' } } });
      expect(page.body).toMatchObject({ total: 2, page: 2, limit: 1 });
      expect(itemsOf(page.body as unknown)).toHaveLength(1);
    });

    it('answers an empty page for a tournament without teams', async () => {
      const response = await asBoard().get(route);

      expect(response.body).toStrictEqual({ items: [], total: 0, page: 1, limit: 20 });
    });

    it('answers 404 TOURNAMENT_NOT_FOUND to the list of a tournament of another league', async () => {
      const ofB = await createTournament(organizationB, boardOfBToken);

      const response = await asBoard().get(entriesOf(organizationA, ofB));

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
    });

    it('answers one entry with its team', async () => {
      const created = idOf((await register().expect(201)).body as unknown);

      const response = await client(scorerToken).get(`${route}/${created.toUpperCase()}`);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ id: created, tournamentId, team: { id: teamId } });
    });

    it('answers 404 TEAM_ENTRY_NOT_FOUND for a missing entry or one of another tournament', async () => {
      const created = idOf((await register().expect(201)).body as unknown);
      const otherTournament = await createTournament();

      const missing = await asBoard().get(`${route}/${MISSING_ID}`);
      const elsewhere = await asBoard().get(`${entriesOf(organizationA, otherTournament)}/${created}`);

      expect(missing.status).toBe(404);
      expect(missing.body).toStrictEqual({ code: 'TEAM_ENTRY_NOT_FOUND' });
      expect(elsewhere.body).toStrictEqual({ code: 'TEAM_ENTRY_NOT_FOUND' });
    });

    it('answers 404 ROUTE_NOT_FOUND to DELETE: there is no withdrawal yet', async () => {
      const created = idOf((await register().expect(201)).body as unknown);

      const response = await request(app.getHttpServer())
        .delete(`${route}/${created}`)
        .set('Authorization', `Bearer ${boardToken}`);

      expect(response.status).toBe(404);
      expectErrorBody(response.body as unknown, 'ROUTE_NOT_FOUND');
    });
  });

  describe('deleting the tournament', () => {
    function deleteTournament(id: string): request.Test {
      return request(app.getHttpServer())
        .delete(`${under(organizationA, 'tournaments')}/${id}`)
        .set('Authorization', `Bearer ${boardToken}`);
    }

    async function orphanEntries(): Promise<number> {
      const entries = await teamEntryModel.find().lean<{ tournamentId: Types.ObjectId }[]>().exec();
      const tournaments = await tournamentModel.find().lean<{ _id: Types.ObjectId }[]>().exec();
      const existing = new Set(tournaments.map(({ _id }) => _id.toHexString()));
      return entries.filter(({ tournamentId }) => !existing.has(tournamentId.toHexString())).length;
    }

    it('answers 409 TOURNAMENT_HAS_TEAMS for a draft with registered teams and keeps both', async () => {
      await register().expect(201);

      const response = await deleteTournament(tournamentId);

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TOURNAMENT_HAS_TEAMS' });
      expect(await storedTournament(tournamentId)).not.toBeNull();
      expect(await teamEntryModel.countDocuments().exec()).toBe(1);
    });

    it('deletes a draft without teams', async () => {
      const response = await deleteTournament(tournamentId);

      expect(response.status).toBe(204);
    });

    it('never leaves an orphan entry or answers 500 when a registration and the delete race', async () => {
      const outcomes: string[] = [];
      for (let round = 0; round < 6; round++) {
        const target = await createTournament();

        const [registered, deleted] = await Promise.all([
          register(teamId, entriesOf(organizationA, target)),
          deleteTournament(target),
        ]);

        outcomes.push(`${String(registered.status)}/${String(deleted.status)}`);
        if (registered.status === 201) {
          expect(deleted.body).toStrictEqual({ code: 'TOURNAMENT_HAS_TEAMS' });
        } else {
          expect(registered.body).toStrictEqual({ code: 'TOURNAMENT_NOT_FOUND' });
        }
      }

      for (const outcome of outcomes) expect(['201/409', '404/204']).toContain(outcome);
      expect(await orphanEntries()).toBe(0);
    });
  });
});
