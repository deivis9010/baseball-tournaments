import { LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type ClientSession, type Connection, type Model, Types } from 'mongoose';
import request from 'supertest';
import { AppError } from '../../src/common/errors/app-error';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { LeagueContextService } from '../../src/modules/league/league-context.service';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import { Category } from '../../src/modules/categories/schemas/category.schema';
import { Season } from '../../src/modules/seasons/schemas/season.schema';
import { TeamEntry } from '../../src/modules/team-entries/schemas/team-entry.schema';
import { Team } from '../../src/modules/teams/schemas/team.schema';
import { TeamsService } from '../../src/modules/teams/teams.service';
import { Tournament } from '../../src/modules/tournaments/schemas/tournament.schema';
import { TournamentsService } from '../../src/modules/tournaments/tournaments.service';
import { buildCategoryInput } from '../builders/category.builder';
import { buildOrganizationInput } from '../builders/organization.builder';
import { buildTeamInput } from '../builders/team.builder';
import { buildTournamentInput, type TournamentReferences } from '../builders/tournament.builder';
import { buildUserInput } from '../builders/user.builder';
import { createTestApp } from '../helpers/create-test-app';
import { expectErrorBody } from '../helpers/expect-error-body';

const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };
const ROUNDS = 6;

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

function codeOf(error: unknown): string | undefined {
  return error instanceof AppError ? error.code : undefined;
}

/**
 * The write-skew guard of team registration: the registration locks the tournament and the team, so a
 * concurrent close of the tournament or deactivation of the team never lets an entry commit on a stale
 * snapshot, and a board member's ordinary edit of either document still succeeds (no public revision).
 */
describe('Team entries, concurrency (e2e)', () => {
  let app: NestExpressApplication;
  let connection: Connection;
  let teamEntryModel: Model<TeamEntry>;
  let teamModel: Model<Team>;
  let tournamentModel: Model<Tournament>;
  let organizationA: string;
  let organizationB: string;
  let references: TournamentReferences;
  let boardToken: string;
  let managerToken: string;
  let boardOfBToken: string;
  let tournamentId: string;
  let teamId: string;

  function http(token = boardToken) {
    const server = app.getHttpServer();
    return {
      get: (path: string) => request(server).get(path).set('Authorization', `Bearer ${token}`),
      post: (path: string) => request(server).post(path).set('Authorization', `Bearer ${token}`),
      patch: (path: string) => request(server).patch(path).set('Authorization', `Bearer ${token}`),
    };
  }

  function under(organizationId: string, resource: string): string {
    return `/api/organizations/${organizationId}/${resource}`;
  }

  function entriesOf(tournament = tournamentId, organizationId = organizationA): string {
    return `${under(organizationId, 'tournaments')}/${tournament}/team-entries`;
  }

  async function memberWith(role: string, organizationId: string): Promise<string> {
    const user = await app.get(UsersRepository).create(buildUserInput());
    await app.get(OrganizationsService).addMembership(organizationId, { userId: user.id, role }, SYSTEM_CONTEXT);
    const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
    return token;
  }

  async function createTournament(): Promise<string> {
    const response = await http()
      .post(under(organizationA, 'tournaments'))
      .send(buildTournamentInput(references))
      .expect(201);
    return idOf(response.body as unknown);
  }

  async function createTeam(organizationId = organizationA, token = boardToken): Promise<string> {
    const response = await http(token)
      .post(under(organizationId, 'teams'))
      .send(buildTeamInput({ colors: { primary: '#aabbcc' } }))
      .expect(201);
    return idOf(response.body as unknown);
  }

  function register(team = teamId, tournament = tournamentId): request.Test {
    return http().post(entriesOf(tournament)).send({ teamId: team });
  }

  function patchTeam(team: string, body: object): request.Test {
    return http()
      .patch(`${under(organizationA, 'teams')}/${team}`)
      .send(body);
  }

  function setStatus(tournament: string, status: string): request.Test {
    return http()
      .patch(`${under(organizationA, 'tournaments')}/${tournament}/status`)
      .send({ status });
  }

  async function entriesOfTeam(team: string): Promise<number> {
    return teamEntryModel.countDocuments({ teamId: new Types.ObjectId(team) }).exec();
  }

  /**
   * Runs the first steps of a registration in a transaction (league check, which fixes the snapshot),
   * lets `between` commit a concurrent write on the first attempt only, then runs `lock`. Mongoose retries
   * the whole work on a transient error, like the service's `TransactionRunner`.
   */
  async function registrationSteps(
    between: () => Promise<void>,
    lock: (session: ClientSession) => Promise<unknown>,
  ): Promise<{ attempts: number; error: unknown }> {
    let attempts = 0;
    try {
      await connection.transaction(async (session) => {
        attempts += 1;
        await app.get(LeagueContextService).assertLeagueExists(organizationA, session);
        if (attempts === 1) await between();
        await lock(session);
      });
      return { attempts, error: null };
    } catch (error) {
      return { attempts, error };
    }
  }

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED } });
    connection = app.get<Connection>(getConnectionToken());
    teamEntryModel = app.get<Model<TeamEntry>>(getModelToken(TeamEntry.name));
    teamModel = app.get<Model<Team>>(getModelToken(Team.name));
    tournamentModel = app.get<Model<Tournament>>(getModelToken(Tournament.name));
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
    const organizations = app.get(OrganizationsService);
    organizationA = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    organizationB = (await organizations.createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    boardToken = await memberWith(LEAGUE_ROLES.BOARD, organizationA);
    managerToken = await memberWith(LEAGUE_ROLES.MANAGER, organizationA);
    boardOfBToken = await memberWith(LEAGUE_ROLES.BOARD, organizationB);
    const season = await http().post(under(organizationA, 'seasons')).send({ year: 2026 }).expect(201);
    const category = await http().post(under(organizationA, 'categories')).send(buildCategoryInput()).expect(201);
    references = { seasonId: idOf(season.body as unknown), categoryId: idOf(category.body as unknown) };
  });

  beforeEach(async () => {
    await Promise.all([teamEntryModel.deleteMany({}), teamModel.deleteMany({}), tournamentModel.deleteMany({})]);
    tournamentId = await createTournament();
    teamId = await createTeam();
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await app.close();
  });

  describe('write skew guard, deterministic interleaving', () => {
    it('does not lock a team deactivated after the registration read its snapshot: the retry answers TEAM_INACTIVE', async () => {
      const { attempts, error } = await registrationSteps(
        async () => {
          await patchTeam(teamId, { active: false }).expect(200);
        },
        (session) => app.get(TeamsService).lockActiveTeam(organizationA, teamId, session),
      );

      expect(codeOf(error)).toBe('TEAM_INACTIVE');
      expect(attempts).toBe(2);
    });

    it.each([
      ['cancelled', ['cancelled']],
      ['finished', ['active', 'finished']],
    ])(
      'does not lock a tournament %s after the registration read its snapshot: the retry answers TOURNAMENT_CLOSED',
      async (_status, moves) => {
        const { attempts, error } = await registrationSteps(
          async () => {
            for (const status of moves) await setStatus(tournamentId, status).expect(200);
          },
          (session) => app.get(TournamentsService).lockOpenTournament(organizationA, tournamentId, session),
        );

        expect(codeOf(error)).toBe('TOURNAMENT_CLOSED');
        expect(attempts).toBe(2);
      },
    );
  });

  describe('races over HTTP', () => {
    it('never commits an entry after a concurrent deactivation of the team, nor answers 500', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const team = await createTeam();

        const [registered, deactivated] = await Promise.all([register(team), patchTeam(team, { active: false })]);

        expect(deactivated.status).toBe(200);
        expect([201, 409]).toContain(registered.status);
        if (registered.status === 409) {
          expect(registered.body).toStrictEqual({ code: 'TEAM_INACTIVE' });
          expect(await entriesOfTeam(team)).toBe(0);
        } else {
          expect(await entriesOfTeam(team)).toBe(1);
        }
      }
    });

    it.each(['cancelled', 'active'])('never answers 500 when a registration and a move to %s race', async (status) => {
      for (let round = 0; round < ROUNDS; round++) {
        const target = await createTournament();

        const [registered, moved] = await Promise.all([register(teamId, target), setStatus(target, status)]);

        expect(moved.status).toBe(200);
        if (status === 'cancelled' && registered.status !== 201) {
          expect(registered.body).toStrictEqual({ code: 'TOURNAMENT_CLOSED' });
        } else {
          expect(registered.status).toBe(201);
        }
      }
    });

    it('lets the board rename or recolor a team and edit or tune a tournament while it registers: no stale 409', async () => {
      const teams = [await createTeam(), await createTeam(), await createTeam()];

      const responses = await Promise.all([
        ...teams.map((team) => register(team)),
        patchTeam(teams[0] ?? '', { name: 'Fake Renamed Club' }),
        patchTeam(teams[1] ?? '', { colors: { primary: '#123456' } }),
        http()
          .patch(`${under(organizationA, 'tournaments')}/${tournamentId}`)
          .send({ name: 'Fake Renamed Cup' }),
        http()
          .patch(`${under(organizationA, 'tournaments')}/${tournamentId}/settings`)
          .send({ changes: { innings: 5 }, reason: 'Fake reason: agreed by the board' }),
      ]);

      expect(responses.map(({ status }) => status)).toEqual([201, 201, 201, 200, 200, 200, 200]);
    });
  });

  describe('reads after a change', () => {
    it("shows the team's current name and colors after it is renamed and recolored", async () => {
      await register().expect(201);
      await patchTeam(teamId, { name: 'Fake Later Name', colors: { primary: '#0a0b0c', secondary: '#ffffff' } }).expect(
        200,
      );

      const list = await http().get(entriesOf());

      expect(itemsOf(list.body as unknown)[0]?.team).toMatchObject({
        name: 'Fake Later Name',
        colors: { primary: '#0a0b0c', secondary: '#ffffff' },
      });
    });

    it('lists every entry across pages, each with its own team, beyond one page of 20', async () => {
      const teams = [teamId];
      for (let index = 0; index < 22; index++) teams.push(await createTeam());
      for (const team of teams) await register(team).expect(201);

      const first = await http().get(entriesOf()).query({ page: 1, limit: 20 });
      const second = await http().get(entriesOf()).query({ page: 2, limit: 20 });

      const listed = [...itemsOf(first.body as unknown), ...itemsOf(second.body as unknown)];
      expect(first.body).toMatchObject({ total: 23 });
      expect(listed.map((item) => item.teamId)).toEqual(teams);
      for (const item of listed) expect(isRecord(item.team) ? item.team.id : null).toBe(item.teamId);
    });

    it('never returns the internal revision of the team or the tournament', async () => {
      await register().expect(201);

      const team = await http().get(`${under(organizationA, 'teams')}/${teamId}`);
      const tournament = await http().get(`${under(organizationA, 'tournaments')}/${tournamentId}`);

      expect(team.body).not.toHaveProperty('revision');
      expect(tournament.body).not.toHaveProperty('revision');
      expect((await teamModel.collection.findOne({ _id: new Types.ObjectId(teamId) }))?.revision).toBe(1);
    });
  });

  describe('access and isolation', () => {
    it('answers 403 FORBIDDEN to a manager who tries to register a team', async () => {
      const response = await http(managerToken).post(entriesOf()).send({ teamId });

      expect(response.status).toBe(403);
      expectErrorBody(response.body as unknown, 'FORBIDDEN');
      expect(await teamEntryModel.countDocuments().exec()).toBe(0);
    });

    it('answers 404 TEAM_ENTRY_NOT_FOUND to an entry of another league reached through this league', async () => {
      const seasonB = await http(boardOfBToken).post(under(organizationB, 'seasons')).send({ year: 2026 }).expect(201);
      const categoryB = await http(boardOfBToken)
        .post(under(organizationB, 'categories'))
        .send(buildCategoryInput())
        .expect(201);
      const tournamentB = idOf(
        (
          await http(boardOfBToken)
            .post(under(organizationB, 'tournaments'))
            .send(
              buildTournamentInput({
                seasonId: idOf(seasonB.body as unknown),
                categoryId: idOf(categoryB.body as unknown),
              }),
            )
            .expect(201)
        ).body as unknown,
      );
      const teamB = await createTeam(organizationB, boardOfBToken);
      const entryB = idOf(
        (await http(boardOfBToken).post(entriesOf(tournamentB, organizationB)).send({ teamId: teamB }).expect(201))
          .body as unknown,
      );

      const response = await http().get(`${entriesOf()}/${entryB}`);

      expect(response.status).toBe(404);
      expect(response.body).toStrictEqual({ code: 'TEAM_ENTRY_NOT_FOUND' });
    });

    it.each([
      ['an operator object', { teamId: { $ne: null } }],
      ['an array', { teamId: [new Types.ObjectId().toHexString()] }],
    ])('answers 400 VALIDATION_FAILED to %s as the team id', async (_case, body) => {
      const response = await http().post(entriesOf()).send(body);

      expect(response.status).toBe(400);
      expectErrorBody(response.body as unknown, 'VALIDATION_FAILED');
      expect(await teamEntryModel.countDocuments().exec()).toBe(0);
    });
  });
});
