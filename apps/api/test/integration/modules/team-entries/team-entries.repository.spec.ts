import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { ClockModule } from '../../../../src/common/time/clock.module';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { OrganizationsModule } from '../../../../src/core/organizations/organizations.module';
import { TeamEntry } from '../../../../src/modules/team-entries/schemas/team-entry.schema';
import { TeamEntriesModule } from '../../../../src/modules/team-entries/team-entries.module';
import { TeamEntriesRepository } from '../../../../src/modules/team-entries/team-entries.repository';
import type { CreateTeamEntryData } from '../../../../src/modules/team-entries/team-entries.types';
import {
  TOURNAMENT_TEAM_USAGE,
  type TournamentTeamUsage,
} from '../../../../src/modules/tournaments/tournament-team-usage';

/** Fake roles: the repository must not depend on the league's real roles. */
const FAKE_ROLES = { roles: ['roleA'], adminRoles: ['roleA'] };
const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();
const TOURNAMENT = new Types.ObjectId().toHexString();
const OTHER_TOURNAMENT = new Types.ObjectId().toHexString();

function buildData(overrides: Partial<CreateTeamEntryData> = {}): CreateTeamEntryData {
  return {
    leagueId: LEAGUE_A,
    tournamentId: TOURNAMENT,
    teamId: new Types.ObjectId().toHexString(),
    joinedOn: '2026-03-01',
    ...overrides,
  };
}

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('TeamEntriesRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let teamEntryModel: Model<TeamEntry>;
  let repository: TeamEntriesRepository;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        AppConfigModule,
        ClockModule,
        DatabaseModule,
        OrganizationsModule.forRoot(FAKE_ROLES),
        TeamEntriesModule,
      ],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    teamEntryModel = moduleRef.get<Model<TeamEntry>>(getModelToken(TeamEntry.name));
    repository = moduleRef.get(TeamEntriesRepository);
    await teamEntryModel.syncIndexes();
  });

  beforeEach(async () => {
    await teamEntryModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  describe('unique index', () => {
    it('builds a unique { leagueId, tournamentId, teamId } index', async () => {
      const indexes = await teamEntryModel.collection.indexes();

      const unique = indexes.find((index) => index.name === 'leagueId_1_tournamentId_1_teamId_1');
      expect(unique).toMatchObject({ key: { leagueId: 1, tournamentId: 1, teamId: 1 }, unique: true });
    });

    it('rejects the same team twice in a tournament with the index fields', async () => {
      const data = buildData();
      await repository.create(data);

      const error = await errorOf(repository.create({ ...data, joinedOn: '2026-03-02' }));

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['leagueId', 'tournamentId', 'teamId'] });
    });

    it('allows the same team in another tournament', async () => {
      const data = buildData();
      await repository.create(data);

      const other = await repository.create({ ...data, tournamentId: OTHER_TOURNAMENT });

      expect(other.tournamentId).toBe(OTHER_TOURNAMENT);
    });
  });

  describe('create', () => {
    it('stores an active entry and returns only the public fields', async () => {
      const data = buildData();

      const created = await repository.create(data);

      expect(created).toMatchObject({ ...data, status: 'active' });
      expect(Object.keys(created).sort()).toEqual([
        'createdAt',
        'id',
        'joinedOn',
        'leagueId',
        'status',
        'teamId',
        'tournamentId',
        'updatedAt',
      ]);
    });

    it('rejects a joinedOn that is not a calendar date', async () => {
      const error = await errorOf(repository.create(buildData({ joinedOn: '01/03/2026' })));

      expect(error).toMatchObject({ name: 'ValidationError' });
    });
  });

  describe('reads', () => {
    it('lists the entries of one tournament of one league in registration order', async () => {
      const first = await repository.create(buildData());
      const second = await repository.create(buildData());
      await repository.create(buildData({ tournamentId: OTHER_TOURNAMENT }));
      await repository.create(buildData({ leagueId: LEAGUE_B }));

      const page = await repository.findPage(LEAGUE_A, TOURNAMENT, { page: 1, limit: 20 });

      expect(page.total).toBe(2);
      expect(page.items.map(({ id }) => id)).toEqual([first.id, second.id]);
    });

    it('pages without overlapping', async () => {
      const created = [];
      for (let index = 0; index < 3; index++) created.push(await repository.create(buildData()));

      const second = await repository.findPage(LEAGUE_A, TOURNAMENT, { page: 2, limit: 2 });

      expect(second).toMatchObject({ total: 3 });
      expect(second.items.map(({ id }) => id)).toEqual([created[2]?.id]);
    });

    it('finds an entry only under its league and tournament', async () => {
      const created = await repository.create(buildData());

      const found = await repository.findById(LEAGUE_A, TOURNAMENT, created.id);
      const otherLeague = await repository.findById(LEAGUE_B, TOURNAMENT, created.id);
      const otherTournament = await repository.findById(LEAGUE_A, OTHER_TOURNAMENT, created.id);

      expect(found?.id).toBe(created.id);
      expect(otherLeague).toBeNull();
      expect(otherTournament).toBeNull();
    });
  });

  describe('tournament team usage port', () => {
    it('tells whether a tournament of the league has entries, reading with the given session', async () => {
      const usage = moduleRef.get<TournamentTeamUsage>(TOURNAMENT_TEAM_USAGE);
      await repository.create(buildData());
      const session = await connection.startSession();

      try {
        expect(await usage.hasTeams(LEAGUE_A, TOURNAMENT, session)).toBe(true);
        expect(await usage.hasTeams(LEAGUE_A, OTHER_TOURNAMENT, session)).toBe(false);
        expect(await usage.hasTeams(LEAGUE_B, TOURNAMENT, session)).toBe(false);
      } finally {
        await session.endSession();
      }
    });
  });
});
