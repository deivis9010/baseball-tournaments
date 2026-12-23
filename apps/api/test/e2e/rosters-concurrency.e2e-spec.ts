import { CURP_NOTICE_VERSION, LEAGUE_ROLES } from '@baseball-tournaments/contracts/baseball';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { type ClientSession, type Connection, type Model, Types } from 'mongoose';
import request from 'supertest';
import { AccessTokenService } from '../../src/core/auth/access-token.service';
import type { AuditContext } from '../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../src/core/audit-log/schemas/audit-log.schema';
import { OrganizationsService } from '../../src/core/organizations/organizations.service';
import { Membership } from '../../src/core/organizations/schemas/membership.schema';
import { Organization } from '../../src/core/organizations/schemas/organization.schema';
import { User } from '../../src/core/users/schemas/user.schema';
import { UsersRepository } from '../../src/core/users/users.repository';
import { Category } from '../../src/modules/categories/schemas/category.schema';
import { LeagueContextService } from '../../src/modules/league/league-context.service';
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
import { UNTHROTTLED } from '../helpers/unthrottled';

const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
const UNLIMITED = { ttlMs: 60_000, limit: 10_000 };
const ROUNDS = 5;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function idOf(body: unknown): string {
  if (!isRecord(body) || typeof body.id !== 'string') throw new Error('expected a body with an id');
  return body.id;
}

/**
 * The write-skew guards of a roster proposal: it locks the tournament and the player, so two proposals of
 * the same player (two teams of a tournament, or two tournaments of a season) never both commit on a
 * stale read of the player's entries, and two proposals of the same new CURP end with one player.
 */
describe('Roster entries, concurrency (e2e)', () => {
  let app: NestExpressApplication;
  let connection: Connection;
  let rosterModel: Model<RosterEntry>;
  let playerModel: Model<Player>;
  let identityModel: Model<PlayerIdentity>;
  let league: string;
  let references: TournamentReferences;
  let boardToken: string;
  let managerAToken: string;
  let managerBToken: string;
  let tournamentId: string;
  let entryA: string;
  let entryB: string;
  let teamA: string;

  function post(path: string, body: object, token = boardToken): request.Test {
    return request(app.getHttpServer()).post(path).set('Authorization', `Bearer ${token}`).send(body);
  }

  function patch(path: string, body: object): request.Test {
    return request(app.getHttpServer()).patch(path).set('Authorization', `Bearer ${boardToken}`).send(body);
  }

  function under(resource: string): string {
    return `/api/organizations/${league}/${resource}`;
  }

  function rosterOf(entry: string, tournament = tournamentId): string {
    return `${under('tournaments')}/${tournament}/team-entries/${entry}/roster-entries`;
  }

  async function memberWith(role: string, teamId?: string): Promise<string> {
    const user = await app.get(UsersRepository).create(buildUserInput());
    await app
      .get(OrganizationsService)
      .addMembership(
        league,
        { userId: user.id, role, ...(teamId === undefined ? {} : { scope: { type: 'team', id: teamId } }) },
        SYSTEM_CONTEXT,
      );
    const { token } = await app.get(AccessTokenService).sign({ sub: user.id, tv: user.tokenVersion });
    return token;
  }

  async function createTournament(): Promise<string> {
    return idOf((await post(under('tournaments'), buildTournamentInput(references)).expect(201)).body as unknown);
  }

  async function createTeam(): Promise<string> {
    return idOf((await post(under('teams'), buildTeamInput()).expect(201)).body as unknown);
  }

  async function register(team: string, tournament = tournamentId): Promise<string> {
    return idOf(
      (await post(`${under('tournaments')}/${tournament}/team-entries`, { teamId: team }).expect(201)).body as unknown,
    );
  }

  async function createPlayer(): Promise<string> {
    return (await app.get(PlayersService).create(league, buildPlayerInput(), SYSTEM_CONTEXT)).id;
  }

  function existing(playerId: string, number = 7): object {
    return { playerId, number, positions: [] };
  }

  function withCurp(curp: string, number = 7): object {
    return {
      newPlayer: {
        firstName: 'Jugador',
        lastName: 'Carrera',
        curp,
        noticeVersion: CURP_NOTICE_VERSION,
        noticeAccepted: true,
      },
      number,
      positions: [],
    };
  }

  async function activeEntriesOf(playerId: string): Promise<number> {
    return rosterModel.countDocuments({ playerId: new Types.ObjectId(playerId), active: true }).exec();
  }

  beforeAll(async () => {
    app = await createTestApp({ config: { rateLimit: UNLIMITED }, providers: [UNTHROTTLED] });
    connection = app.get<Connection>(getConnectionToken());
    rosterModel = app.get<Model<RosterEntry>>(getModelToken(RosterEntry.name));
    playerModel = app.get<Model<Player>>(getModelToken(Player.name));
    identityModel = app.get<Model<PlayerIdentity>>(getModelToken(PlayerIdentity.name));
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
    league = (await app.get(OrganizationsService).createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT)).id;
    boardToken = await memberWith(LEAGUE_ROLES.BOARD);
    const season = await post(under('seasons'), { year: 2026 }).expect(201);
    const category = await post(under('categories'), buildCategoryInput()).expect(201);
    references = { seasonId: idOf(season.body as unknown), categoryId: idOf(category.body as unknown) };
    teamA = await createTeam();
    const teamB = await createTeam();
    managerAToken = await memberWith(LEAGUE_ROLES.MANAGER, teamA);
    managerBToken = await memberWith(LEAGUE_ROLES.MANAGER, teamB);
    tournamentId = await createTournament();
    entryA = await register(teamA);
    entryB = await register(teamB);
  });

  beforeEach(async () => {
    await Promise.all([rosterModel.deleteMany({}), playerModel.deleteMany({}), identityModel.deleteMany({})]);
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await app.close();
  });

  describe('write skew guard, deterministic interleaving', () => {
    it('does not lock a player proposed elsewhere after the proposal read its snapshot: it retries and sees the entry', async () => {
      const playerId = await createPlayer();
      const other = await createTournament();
      const otherEntry = await register(teamA, other);
      let attempts = 0;
      let seen = -1;

      await connection.transaction(async (session: ClientSession) => {
        attempts += 1;
        await app.get(LeagueContextService).assertLeagueExists(league, session);
        if (attempts === 1) await post(rosterOf(otherEntry, other), existing(playerId)).expect(201);
        await app.get(PlayersService).lockForRoster(league, playerId, session);
        seen = await rosterModel
          .countDocuments({ playerId: new Types.ObjectId(playerId), active: true })
          .session(session)
          .exec();
      });

      expect(attempts).toBe(2);
      expect(seen).toBe(1);
    });

    describe('through the proposal itself', () => {
      afterEach(() => {
        jest.restoreAllMocks();
      });

      /**
       * Makes the first proposal to `tournament` wait, after its snapshot is taken (the league read) and
       * before it locks the tournament, until `meanwhile` has committed. Later attempts and other
       * tournaments run untouched, so the order is forced, not left to luck.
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

      it('refuses a player that another tournament of the season took while the proposal ran (player lock)', async () => {
        const first = await createTournament();
        const second = await createTournament();
        for (const id of [first, second]) {
          await patch(`${under('tournaments')}/${id}/settings`, {
            changes: { oneCategoryPerSeason: true },
            reason: 'Fake reason: agreed by the board',
          }).expect(200);
        }
        const firstEntry = await register(teamA, first);
        const secondEntry = await register(teamA, second);
        const playerId = await createPlayer();
        const guard = interleaveBeforeLocking(first, () =>
          post(rosterOf(secondEntry, second), existing(playerId, 9), managerAToken).expect(201),
        );

        const response = await post(rosterOf(firstEntry, first), existing(playerId), managerAToken);

        expect(guard.attempts()).toBe(2);
        expect(response.status).toBe(409);
        expect(response.body).toStrictEqual({ code: 'ROSTER_ONE_CATEGORY_PER_SEASON' });
        expect(await activeEntriesOf(playerId)).toBe(1);
      });

      it('refuses a number that another proposal of the team took while the proposal ran (tournament lock)', async () => {
        const [firstPlayer, secondPlayer] = [await createPlayer(), await createPlayer()];
        const guard = interleaveBeforeLocking(tournamentId, () =>
          post(rosterOf(entryA), existing(secondPlayer, 7), managerAToken).expect(201),
        );

        const response = await post(rosterOf(entryA), existing(firstPlayer, 7), managerAToken);

        expect(guard.attempts()).toBe(2);
        expect(response.status).toBe(409);
        expect(response.body).toStrictEqual({ code: 'ROSTER_NUMBER_TAKEN' });
        expect(
          await rosterModel.countDocuments({ teamEntryId: new Types.ObjectId(entryA), number: 7, active: true }).exec(),
        ).toBe(1);
      });

      it('refuses a player that another team of the tournament took while the proposal ran', async () => {
        const playerId = await createPlayer();
        const guard = interleaveBeforeLocking(tournamentId, () =>
          post(rosterOf(entryB), existing(playerId, 3), managerBToken).expect(201),
        );

        const response = await post(rosterOf(entryA), existing(playerId, 4), managerAToken);

        expect(guard.attempts()).toBe(2);
        expect(response.status).toBe(409);
        expect(response.body).toStrictEqual({ code: 'ROSTER_PLAYER_ALREADY_REGISTERED' });
        expect(await activeEntriesOf(playerId)).toBe(1);
      });
    });

    it('keeps the public revision of the player: an edit based on it still succeeds after proposals', async () => {
      const playerId = await createPlayer();
      await post(rosterOf(entryA), existing(playerId), managerAToken).expect(201);

      const response = await patch(`${under('players')}/${playerId}`, { revision: 1, firstName: 'Editado' });

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ revision: 2 });
      expect(response.body).not.toHaveProperty('rosterRevision');
    });
  });

  describe('races over HTTP', () => {
    it('lets only one of two teams take the same player at once, and never answers 500', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const playerId = await createPlayer();

        const responses = await Promise.all([
          post(rosterOf(entryA), existing(playerId, round), managerAToken),
          post(rosterOf(entryB), existing(playerId, round), managerBToken),
        ]);

        expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
        expect(responses.find(({ status }) => status === 409)?.body).toStrictEqual({
          code: 'ROSTER_PLAYER_ALREADY_REGISTERED',
        });
        expect(await activeEntriesOf(playerId)).toBe(1);
      }
    });

    it('lets only one of two teams take the same new CURP at once, with one player and one identity', async () => {
      for (let round = 0; round < ROUNDS; round++) {
        const curp = buildSyntheticCurp({ birthDate: `90061${String(round)}` });

        const responses = await Promise.all([
          post(rosterOf(entryA), withCurp(curp, round), managerAToken),
          post(rosterOf(entryB), withCurp(curp, round), managerBToken),
        ]);

        expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
        expect(responses.find(({ status }) => status === 409)?.body).toStrictEqual({
          code: 'ROSTER_PLAYER_ALREADY_REGISTERED',
        });
      }
      expect(await identityModel.countDocuments().exec()).toBe(ROUNDS);
      expect(await playerModel.countDocuments().exec()).toBe(ROUNDS);
      expect(await rosterModel.countDocuments().exec()).toBe(ROUNDS);
    });

    it('links both proposals of the same new CURP in two tournaments to one player', async () => {
      const other = await createTournament();
      const otherEntry = await register(teamA, other);
      const curp = buildSyntheticCurp({ birthDate: '880101' });

      const responses = await Promise.all([
        post(rosterOf(entryA), withCurp(curp), managerAToken),
        post(rosterOf(otherEntry, other), withCurp(curp), managerAToken),
      ]);

      expect(responses.map(({ status }) => status)).toEqual([201, 201]);
      expect(responses.map(({ body }) => (body as { playerSource: string }).playerSource).sort()).toEqual([
        'created',
        'matchedByCurp',
      ]);
      expect(await playerModel.countDocuments().exec()).toBe(1);
    });

    it('lets only one of two tournaments of a season take the player when both allow one category', async () => {
      const first = await createTournament();
      const second = await createTournament();
      const reason = 'Fake reason: agreed by the board';
      for (const id of [first, second]) {
        await patch(`${under('tournaments')}/${id}/settings`, {
          changes: { oneCategoryPerSeason: true },
          reason,
        }).expect(200);
      }
      const entries = [await register(teamA, first), await register(teamA, second)];

      for (let round = 0; round < ROUNDS; round++) {
        const playerId = await createPlayer();

        const responses = await Promise.all([
          post(rosterOf(entries[0] ?? '', first), existing(playerId, round), managerAToken),
          post(rosterOf(entries[1] ?? '', second), existing(playerId, round), managerAToken),
        ]);

        expect(responses.map(({ status }) => status).sort()).toEqual([201, 409]);
        expect(responses.find(({ status }) => status === 409)?.body).toStrictEqual({
          code: 'ROSTER_ONE_CATEGORY_PER_SEASON',
        });
        expect(await activeEntriesOf(playerId)).toBe(1);
      }
    });
  });
});
