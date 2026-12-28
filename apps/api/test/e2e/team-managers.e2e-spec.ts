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
import { TEAM_MANAGER_ASSIGN_RATE_LIMIT } from '../../src/modules/team-managers/team-managers.controller';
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
const ISO_DATE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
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

function under(organizationId: string, resource: string): string {
  return `/api/organizations/${organizationId}/${resource}`;
}

function managersOf(organizationId: string, teamId: string): string {
  return `${under(organizationId, 'teams')}/${teamId}/managers`;
}

interface Client {
  get(path: string): request.Test;
  post(path: string): request.Test;
  patch(path: string): request.Test;
  delete(path: string): request.Test;
}

describe('Team managers (e2e)', () => {
  let app: NestExpressApplication;
  let membershipModel: Model<Membership>;
  let auditLogModel: Model<AuditLog>;
  let organizations: OrganizationsService;
  let users: UsersRepository;
  let organizationA: string;
  let organizationB: string;
  let referencesA: TournamentReferences;
  let boardToken: string;
  let scorerToken: string;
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

  async function tokenFor(user: Pick<UserRecord, 'id' | 'tokenVersion'>): Promise<string> {
    const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
    return token;
  }

  async function memberWith(role: string, organizationId: string): Promise<string> {
    const user = await users.create(buildUserInput());
    await organizations.addMembership(organizationId, { userId: user.id, role }, SYSTEM_CONTEXT);
    return tokenFor(user);
  }

  async function createTeam(organizationId = organizationA, token = boardToken): Promise<string> {
    const response = await client(token).post(under(organizationId, 'teams')).send(buildTeamInput()).expect(201);
    return idOf(response.body as unknown);
  }

  /** A manager membership written straight through the core, so setup does not spend the route's rate limit. */
  async function makeManager(user: UserRecord, teamId: string, organizationId = organizationA): Promise<string> {
    const created = await organizations.addMembership(
      organizationId,
      { userId: user.id, role: LEAGUE_ROLES.MANAGER, scope: { type: 'team', id: teamId } },
      SYSTEM_CONTEXT,
    );
    return created.id;
  }

  function assign(teamId: string, email: string, token = boardToken, organizationId = organizationA): request.Test {
    return client(token).post(managersOf(organizationId, teamId)).send({ email });
  }

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED } });
    membershipModel = app.get<Model<Membership>>(getModelToken(Membership.name));
    auditLogModel = app.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    organizations = app.get(OrganizationsService);
    users = app.get(UsersRepository);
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
    superAdminToken = await tokenFor(
      await users.create(buildUserInput({ platformRoles: [PLATFORM_ROLES.SUPER_ADMIN] })),
    );
    const season = await client(boardToken).post(under(organizationA, 'seasons')).send({ year: 2026 }).expect(201);
    const category = await client(boardToken)
      .post(under(organizationA, 'categories'))
      .send(buildCategoryInput())
      .expect(201);
    referencesA = { seasonId: idOf(season.body as unknown), categoryId: idOf(category.body as unknown) };
  });

  afterAll(async () => {
    await app.get<Connection>(getConnectionToken()).dropDatabase();
    await app.close();
  });

  describe('assign', () => {
    let teamId: string;

    beforeEach(async () => {
      teamId = await createTeam();
    });

    it('makes the account with the email a manager of the team and audits it without the email', async () => {
      const account = await users.create(buildUserInput({ email: 'manager1@example.test', displayName: 'Fake Mgr' }));

      const response = await assign(teamId.toUpperCase(), ' Manager1@Example.TEST ');

      expect(response.status).toBe(201);
      expect(response.body).toStrictEqual({
        id: expect.any(String) as unknown,
        userId: account.id,
        email: 'manager1@example.test',
        displayName: 'Fake Mgr',
        accountActive: true,
        createdAt: expect.stringMatching(ISO_DATE) as unknown,
      });
      const stored = await membershipModel
        .findById(idOf(response.body as unknown))
        .lean()
        .exec();
      expect(stored).toMatchObject({ role: 'manager', scope: { type: 'team', id: teamId } });
      expect(stored?.organizationId.toHexString()).toBe(organizationA);
      const entry = await auditLogModel
        .findOne({ action: 'membership.created', entityId: new Types.ObjectId(idOf(response.body as unknown)) })
        .lean()
        .exec();
      expect(entry).toMatchObject({ changedFields: ['userId', 'role', 'scope'] });
      expect(JSON.stringify(entry)).not.toContain('manager1@example.test');
    });

    it('lets a super admin assign too', async () => {
      const account = await users.create(buildUserInput());

      const response = await assign(teamId, account.email, superAdminToken);

      expect(response.status).toBe(201);
    });

    it('answers 409 MEMBERSHIP_EXISTS when the account already manages the team', async () => {
      const account = await users.create(buildUserInput());
      await makeManager(account, teamId);

      const response = await assign(teamId, account.email);

      expect(response.status).toBe(409);
      expectErrorBody(response.body as unknown, 'MEMBERSHIP_EXISTS');
    });

    it('answers 409 MEMBERSHIP_EXISTS when the team id of the path is in uppercase, without a second membership', async () => {
      const account = await users.create(buildUserInput());
      await makeManager(account, teamId);

      const response = await assign(teamId.toUpperCase(), account.email.toUpperCase());

      expect(response.status).toBe(409);
      expectErrorBody(response.body as unknown, 'MEMBERSHIP_EXISTS');
      expect(await membershipModel.countDocuments({ userId: account.id }).exec()).toBe(1);
    });

    it('answers 404 USER_NOT_FOUND alike for an unknown email and an inactive account', async () => {
      const inactive = await users.create(buildUserInput());
      await users.setStatus(inactive.id, 'inactive');

      const unknown = await assign(teamId, 'nobody@example.test');
      const ofInactive = await assign(teamId, inactive.email);

      expect(unknown.status).toBe(404);
      expect(unknown.body).toStrictEqual({ code: 'USER_NOT_FOUND' });
      expect(ofInactive.status).toBe(404);
      expect(ofInactive.body).toStrictEqual({ code: 'USER_NOT_FOUND' });
    });

    it('answers 404 TEAM_NOT_FOUND for a team of another league or a missing one', async () => {
      const account = await users.create(buildUserInput());
      const teamOfB = await createTeam(organizationB, boardOfBToken);

      const ofOtherLeague = await assign(teamOfB, account.email);
      const missing = await assign(MISSING_ID, account.email);

      expect(ofOtherLeague.status).toBe(404);
      expect(ofOtherLeague.body).toStrictEqual({ code: 'TEAM_NOT_FOUND' });
      expect(missing.status).toBe(404);
      expect(await membershipModel.countDocuments({ userId: account.id }).exec()).toBe(0);
    });

    it('answers 409 TEAM_INACTIVE for a deactivated team', async () => {
      const account = await users.create(buildUserInput());
      await client(boardToken)
        .patch(`${under(organizationA, 'teams')}/${teamId}`)
        .send({ active: false })
        .expect(200);

      const response = await assign(teamId, account.email);

      expect(response.status).toBe(409);
      expect(response.body).toStrictEqual({ code: 'TEAM_INACTIVE' });
    });

    it('answers 403 FORBIDDEN to a scorer, a manager and the board of another league', async () => {
      const account = await users.create(buildUserInput());
      const manager = await users.create(buildUserInput());
      await makeManager(manager, teamId);

      const responses = [
        await assign(teamId, account.email, scorerToken),
        await assign(teamId, account.email, await tokenFor(manager)),
        await assign(teamId, account.email, boardOfBToken),
      ];

      for (const response of responses) {
        expect(response.status).toBe(403);
        expectErrorBody(response.body as unknown, 'FORBIDDEN');
      }
      expect(await membershipModel.countDocuments({ userId: account.id }).exec()).toBe(0);
    });

    it('answers 401 UNAUTHENTICATED without a token', async () => {
      const response = await request(app.getHttpServer())
        .post(managersOf(organizationA, teamId))
        .send({ email: 'manager@example.test' });

      expect(response.status).toBe(401);
    });

    it.each([
      ['a malformed email', { email: 'not-an-email' }],
      ['a role in the body', { email: 'manager@example.test', role: 'board' }],
      ['a scope in the body', { email: 'manager@example.test', scope: { type: 'team', id: MISSING_ID } }],
    ])('answers 400 VALIDATION_FAILED for %s', async (_case, body) => {
      const response = await client(boardToken).post(managersOf(organizationA, teamId)).send(body);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });
  });

  describe('candidate', () => {
    let teamId: string;

    beforeEach(async () => {
      teamId = await createTeam();
    });

    function candidate(team: string, email: string, token = boardToken): request.Test {
      return client(token)
        .post(`${managersOf(organizationA, team)}/candidate`)
        .send({ email });
    }

    it('answers the active account with its email and display name, and writes nothing', async () => {
      const account = await users.create(
        buildUserInput({ email: 'candidate1@example.test', displayName: 'Fake Cand' }),
      );

      const response = await candidate(teamId, ' Candidate1@Example.TEST ');

      expect(response.status).toBe(200);
      expect(response.body).toStrictEqual({
        userId: account.id,
        email: 'candidate1@example.test',
        displayName: 'Fake Cand',
      });
      expect(await membershipModel.countDocuments({ userId: account.id }).exec()).toBe(0);
    });

    it('answers 404 USER_NOT_FOUND alike for an unknown email and an inactive account', async () => {
      const inactive = await users.create(buildUserInput());
      await users.setStatus(inactive.id, 'inactive');

      const unknown = await candidate(teamId, 'nobody@example.test');
      const ofInactive = await candidate(teamId, inactive.email);

      expect(unknown.status).toBe(404);
      expect(unknown.body).toStrictEqual({ code: 'USER_NOT_FOUND' });
      expect(ofInactive.status).toBe(404);
      expect(ofInactive.body).toStrictEqual({ code: 'USER_NOT_FOUND' });
    });

    it('answers 404 TEAM_NOT_FOUND for a team of another league or a missing one', async () => {
      const account = await users.create(buildUserInput());
      const teamOfB = await createTeam(organizationB, boardOfBToken);

      const ofOtherLeague = await candidate(teamOfB, account.email);
      const missing = await candidate(MISSING_ID, account.email);

      expect(ofOtherLeague.status).toBe(404);
      expect(ofOtherLeague.body).toStrictEqual({ code: 'TEAM_NOT_FOUND' });
      expect(missing.status).toBe(404);
      expect(missing.body).toStrictEqual({ code: 'TEAM_NOT_FOUND' });
    });

    it('answers 403 FORBIDDEN to a scorer', async () => {
      const account = await users.create(buildUserInput());

      const response = await candidate(teamId, account.email, scorerToken);

      expect(response.status).toBe(403);
      expectErrorBody(response.body as unknown, 'FORBIDDEN');
    });

    it('answers 400 VALIDATION_FAILED for a malformed email', async () => {
      const response = await client(boardToken)
        .post(`${managersOf(organizationA, teamId)}/candidate`)
        .send({
          email: 'not-an-email',
        });

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
    });
  });

  describe('list and remove', () => {
    let teamId: string;
    let otherTeamId: string;

    beforeEach(async () => {
      teamId = await createTeam();
      otherTeamId = await createTeam();
    });

    it("lists only the team's managers, oldest first, with their accounts", async () => {
      const first = await users.create(buildUserInput({ displayName: 'Fake First' }));
      const second = await users.create(buildUserInput());
      const ofOtherTeam = await users.create(buildUserInput());
      await makeManager(first, teamId);
      await makeManager(second, teamId);
      await makeManager(ofOtherTeam, otherTeamId);
      await users.setStatus(second.id, 'inactive');

      const response = await client(boardToken).get(managersOf(organizationA, teamId));

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ total: 2, page: 1, limit: 20 });
      expect(
        itemsOf(response.body as unknown).map(({ userId, email, accountActive }) => [userId, email, accountActive]),
      ).toEqual([
        [first.id, first.email, true],
        [second.id, second.email, false],
      ]);
    });

    it('answers 403 FORBIDDEN to a scorer reading the list, and 404 TEAM_NOT_FOUND for a team of another league', async () => {
      const teamOfB = await createTeam(organizationB, boardOfBToken);

      const asScorer = await client(scorerToken).get(managersOf(organizationA, teamId));
      const otherLeague = await client(boardToken).get(managersOf(organizationA, teamOfB));

      expect(asScorer.status).toBe(403);
      expect(otherLeague.status).toBe(404);
      expect(otherLeague.body).toStrictEqual({ code: 'TEAM_NOT_FOUND' });
    });

    it('removes a manager of the team and audits it', async () => {
      const account = await users.create(buildUserInput());
      const membershipId = await makeManager(account, teamId);

      const response = await client(boardToken).delete(`${managersOf(organizationA, teamId)}/${membershipId}`);

      expect(response.status).toBe(204);
      expect(await membershipModel.findById(membershipId).exec()).toBeNull();
      expect(
        await auditLogModel
          .countDocuments({ action: 'membership.deleted', entityId: new Types.ObjectId(membershipId) })
          .exec(),
      ).toBe(1);
    });

    it('answers 404 MEMBERSHIP_NOT_FOUND for a manager of another team, another role or another league, and keeps them', async () => {
      const account = await users.create(buildUserInput());
      const ofOtherTeam = await makeManager(account, otherTeamId);
      const scorer = (
        await organizations.addMembership(organizationA, { userId: account.id, role: 'scorer' }, SYSTEM_CONTEXT)
      ).id;
      const ofOtherLeague = await makeManager(account, teamId, organizationB);

      const responses = await Promise.all(
        [ofOtherTeam, scorer, ofOtherLeague, MISSING_ID].map((id) =>
          client(boardToken).delete(`${managersOf(organizationA, teamId)}/${id}`),
        ),
      );

      for (const response of responses) {
        expect(response.status).toBe(404);
        expectErrorBody(response.body as unknown, 'MEMBERSHIP_NOT_FOUND');
      }
      expect(await membershipModel.countDocuments({ userId: account.id }).exec()).toBe(3);
    });

    it('lists and removes the managers of a deactivated team', async () => {
      const account = await users.create(buildUserInput());
      const membershipId = await makeManager(account, teamId);
      await client(boardToken)
        .patch(`${under(organizationA, 'teams')}/${teamId}`)
        .send({ active: false })
        .expect(200);

      const listed = await client(boardToken).get(managersOf(organizationA, teamId));
      const removed = await client(boardToken).delete(`${managersOf(organizationA, teamId)}/${membershipId}`);

      expect(listed.status).toBe(200);
      expect(itemsOf(listed.body as unknown).map(({ id }) => id)).toEqual([membershipId]);
      expect(removed.status).toBe(204);
      expect(await membershipModel.findById(membershipId).exec()).toBeNull();
    });

    it('answers 404 MEMBERSHIP_NOT_FOUND for a board membership reached through the managers route, and keeps it', async () => {
      const account = await users.create(buildUserInput());
      const board = (
        await organizations.addMembership(organizationA, { userId: account.id, role: 'board' }, SYSTEM_CONTEXT)
      ).id;

      const response = await client(boardToken).delete(`${managersOf(organizationA, teamId)}/${board}`);

      expect(response.status).toBe(404);
      expectErrorBody(response.body as unknown, 'MEMBERSHIP_NOT_FOUND');
      expect(await membershipModel.findById(board).exec()).not.toBeNull();
    });

    it('answers 404 TEAM_NOT_FOUND when removing through a team of another league, and keeps the membership', async () => {
      const teamOfB = await createTeam(organizationB, boardOfBToken);
      const account = await users.create(buildUserInput());
      const ofB = await makeManager(account, teamOfB, organizationB);

      const response = await client(boardToken).delete(`${managersOf(organizationA, teamOfB)}/${ofB}`);
      const asBoardOfB = await client(boardOfBToken).get(managersOf(organizationA, teamId));

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'TEAM_NOT_FOUND' });
      expect(await membershipModel.findById(ofB).exec()).not.toBeNull();
      expect(asBoardOfB.status).toBe(403);
    });

    it('answers 403 FORBIDDEN to a manager removing itself', async () => {
      const account = await users.create(buildUserInput());
      const membershipId = await makeManager(account, teamId);

      const response = await client(await tokenFor(account)).delete(
        `${managersOf(organizationA, teamId)}/${membershipId}`,
      );

      expect(response.status).toBe(403);
      expect(await membershipModel.findById(membershipId).exec()).not.toBeNull();
    });
  });

  describe('my teams', () => {
    const myTeams = (): string => under(organizationA, 'my-teams');

    async function createTournament(): Promise<string> {
      const response = await client(boardToken)
        .post(under(organizationA, 'tournaments'))
        .send(buildTournamentInput(referencesA))
        .expect(201);
      return idOf(response.body as unknown);
    }

    async function register(tournamentId: string, teamId: string): Promise<void> {
      await client(boardToken)
        .post(`${under(organizationA, 'tournaments')}/${tournamentId}/team-entries`)
        .send({ teamId })
        .expect(201);
    }

    it('shows a manager only its own teams, with their open tournaments', async () => {
      const [mine, notMine] = [await createTeam(), await createTeam()];
      const [open, cancelled] = [await createTournament(), await createTournament()];
      await register(open, mine);
      await register(cancelled, mine);
      await register(open, notMine);
      await client(boardToken)
        .patch(`${under(organizationA, 'tournaments')}/${cancelled}/status`)
        .send({ status: 'cancelled' })
        .expect(200);
      const account = await users.create(buildUserInput());
      await makeManager(account, mine);

      const response = await client(await tokenFor(account)).get(myTeams());

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ total: 1, page: 1, limit: 20 });
      const [team] = itemsOf(response.body as unknown);
      expect(team).toMatchObject({ id: mine, active: true });
      expect(team?.tournaments).toEqual([
        {
          teamEntryId: expect.any(String) as unknown,
          tournamentId: open,
          name: expect.any(String) as unknown,
          status: 'draft',
          joinedOn: expect.any(String) as unknown,
        },
      ]);
    });

    it('gives the board, a scorer and a super admin without a manager membership an empty page', async () => {
      const responses = [
        await client(boardToken).get(myTeams()),
        await client(scorerToken).get(myTeams()),
        await client(superAdminToken).get(myTeams()),
      ];

      for (const response of responses) {
        expect(response.status).toBe(200);
        expect(response.body).toStrictEqual({ items: [], total: 0, page: 1, limit: 20 });
      }
    });

    it('leaves out a manager scope of another league', async () => {
      const teamOfB = await createTeam(organizationB, boardOfBToken);
      const account = await users.create(buildUserInput());
      await organizations.addMembership(organizationA, { userId: account.id, role: 'scorer' }, SYSTEM_CONTEXT);
      await makeManager(account, teamOfB, organizationB);

      const response = await client(await tokenFor(account)).get(myTeams());

      expect(response.body).toMatchObject({ items: [], total: 0 });
    });

    it('gives access on the next request after the board assigns the manager, and takes it away after removal', async () => {
      const teamId = await createTeam();
      const account = await users.create(buildUserInput());
      const token = await tokenFor(account);
      const before = await client(token).get(myTeams());

      const assigned = await assign(teamId, account.email);
      const after = await client(token).get(myTeams());
      await client(boardToken)
        .delete(`${managersOf(organizationA, teamId)}/${idOf(assigned.body as unknown)}`)
        .expect(204);
      const removed = await client(token).get(myTeams());

      expect(before.status).toBe(403);
      expect(assigned.status).toBe(201);
      expect(after.status).toBe(200);
      expect(itemsOf(after.body as unknown).map(({ id }) => id)).toEqual([teamId]);
      expect(removed.status).toBe(403);
    });

    it('stops showing a team on the next request after the board removes the manager from it', async () => {
      const [kept, lost] = [await createTeam(), await createTeam()];
      const account = await users.create(buildUserInput());
      await makeManager(account, kept);
      const lostMembership = await makeManager(account, lost);
      const token = await tokenFor(account);
      const before = await client(token).get(myTeams());

      await client(boardToken)
        .delete(`${managersOf(organizationA, lost)}/${lostMembership}`)
        .expect(204);
      const after = await client(token).get(myTeams());

      expect(
        itemsOf(before.body as unknown)
          .map(({ id }) => id)
          .sort(),
      ).toEqual([kept, lost].sort());
      expect(after.status).toBe(200);
      expect(itemsOf(after.body as unknown).map(({ id }) => id)).toEqual([kept]);
    });
  });
});

describe('Team managers rate limit (e2e)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED } });
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 429 RATE_LIMIT_EXCEEDED once a client went over the assignment limit, whatever the global limit', async () => {
    const server = app.getHttpServer();
    const path = managersOf(MISSING_ID, MISSING_ID);
    for (let sent = 0; sent < TEAM_MANAGER_ASSIGN_RATE_LIMIT.limit; sent += 1) {
      // Without a token: the throttler runs before the session guard, so each one counts.
      await request(server).post(path).send({ email: 'manager@example.test' }).expect(401);
    }

    const response = await request(server).post(path).send({ email: 'manager@example.test' });

    expect(response.status).toBe(429);
    expectErrorBody(response.body as unknown, 'RATE_LIMIT_EXCEEDED');
  });
});
