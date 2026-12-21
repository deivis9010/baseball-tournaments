import { afterAll, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Query, Types } from 'mongoose';
import { ClockModule } from '../../../../src/common/time/clock.module';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { OrganizationsModule } from '../../../../src/core/organizations/organizations.module';
import { NAME_COLLATION } from '../../../../src/modules/league/name-collation';
import { playerNormalizedName } from '../../../../src/modules/players/player-name';
import { PlayersModule } from '../../../../src/modules/players/players.module';
import { PlayersRepository } from '../../../../src/modules/players/players.repository';
import type { CreatePlayerInput, PlayerRecord } from '../../../../src/modules/players/players.types';
import { Player } from '../../../../src/modules/players/schemas/player.schema';
import { buildPlayerInput } from '../../../builders/player.builder';

/** Fake roles: the repository must not depend on the league's real roles. */
const FAKE_ROLES = { roles: ['roleA'], adminRoles: ['roleA'] };
const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();
const FIRST_PAGE = { page: 1, limit: 10 };

describe('PlayersRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let playerModel: Model<Player>;
  let repository: PlayersRepository;

  async function create(overrides: Partial<CreatePlayerInput> = {}, leagueId = LEAGUE_A): Promise<PlayerRecord> {
    const input = buildPlayerInput(overrides);
    return repository.create({ ...input, leagueId, normalizedName: playerNormalizedName(input) });
  }

  async function storedOf(id: string): Promise<Record<string, unknown> | null> {
    return playerModel.collection.findOne({ _id: new Types.ObjectId(id) });
  }

  async function lastNamesFound(search: string): Promise<string[]> {
    const { items, total } = await repository.findPage(LEAGUE_A, { search }, FIRST_PAGE);
    expect(total).toBe(items.length);
    return items.map((item) => item.lastName);
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, OrganizationsModule.forRoot(FAKE_ROLES), PlayersModule],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    playerModel = moduleRef.get<Model<Player>>(getModelToken(Player.name));
    repository = moduleRef.get(PlayersRepository);
    await playerModel.syncIndexes();
  });

  beforeEach(async () => {
    await playerModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  describe('name index and order', () => {
    it('builds a non-unique { leagueId, normalizedName, _id } index with NAME_COLLATION', async () => {
      const indexes = await playerModel.collection.indexes();

      const byName = indexes.find((index) => index.name === 'leagueId_1_normalizedName_1__id_1');
      expect(byName).toMatchObject({ key: { leagueId: 1, normalizedName: 1, _id: 1 } });
      expect(byName?.unique).toBeUndefined();
      expect(byName?.collation).toMatchObject({ locale: NAME_COLLATION.locale, strength: NAME_COLLATION.strength });
    });

    it.each([{}, { search: 'prueba' }])(
      'reads the list %j in index order, without a sort in memory',
      async (filter) => {
        await create();
        const find = jest.spyOn(playerModel, 'find');

        await repository.findPage(LEAGUE_A, filter, FIRST_PAGE);

        // The very query the repository ran, not a copy of it.
        const query: unknown = find.mock.results[0]?.value;
        find.mockRestore();
        if (!(query instanceof Query)) throw new Error('expected the repository to query with find');
        const plan = JSON.stringify(await query.clone().explain('queryPlanner'));
        const winningPlan = plan.slice(plan.indexOf('"winningPlan"'), plan.indexOf('"rejectedPlans"'));
        expect(winningPlan).toContain('"indexName":"leagueId_1_normalizedName_1__id_1"');
        expect(winningPlan).not.toContain('"stage":"SORT"');
      },
    );

    it('pages namesakes in a stable order, without repeating or skipping one', async () => {
      const created: string[] = [];
      for (let index = 0; index < 5; index += 1) {
        created.push((await create({ firstName: 'Jugador', lastName: 'Prueba' })).id);
      }

      const paged: string[] = [];
      for (let page = 1; page <= 5; page += 1) {
        const { items } = await repository.findPage(LEAGUE_A, {}, { page, limit: 1 });
        paged.push(...items.map((item) => item.id));
      }

      expect(paged).toEqual([...created].sort());
    });

    it('orders namesakes by id, not by the order they were stored in', async () => {
      const ids = Array.from({ length: 3 }, () => new Types.ObjectId()).reverse();
      for (const _id of ids) {
        await playerModel.collection.insertOne({
          _id,
          leagueId: new Types.ObjectId(LEAGUE_A),
          firstName: 'Jugador',
          lastName: 'Prueba',
          normalizedName: 'jugador prueba',
          revision: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }

      const { items } = await repository.findPage(LEAGUE_A, {}, FIRST_PAGE);

      expect(items.map((item) => item.id)).toEqual(ids.map((id) => id.toHexString()).sort());
    });

    it('sorts by name ignoring case and accents', async () => {
      await create({ firstName: 'Zeta', lastName: 'C' });
      await create({ firstName: 'álfa', lastName: 'A' });
      await create({ firstName: 'BETA', lastName: 'B' });

      const { items } = await repository.findPage(LEAGUE_A, {}, FIRST_PAGE);

      expect(items.map((item) => item.lastName)).toEqual(['A', 'B', 'C']);
    });
  });

  describe('search', () => {
    beforeEach(async () => {
      await create({ firstName: 'Jugadór', lastName: 'Prueba Uno' });
      await create({ firstName: 'Jugador', lastName: 'Prueba Dos' });
      await create({ firstName: 'Fake', lastName: 'Ñandú (Jr.)' });
      await create({ firstName: 'Jugador', lastName: 'Prueba Otra Liga' }, LEAGUE_B);
    });

    it.each([
      ['JUGADOR', ['Prueba Dos', 'Prueba Uno']],
      ['uno jugadór', ['Prueba Uno']],
      ['  prue   dos ', ['Prueba Dos']],
      ['nandu', ['Ñandú (Jr.)']],
      ['jugador nandu', []],
      ['', ['Ñandú (Jr.)', 'Prueba Dos', 'Prueba Uno']],
    ])('finds with %j every name of the league that has all its words', async (search, expected) => {
      expect(await lastNamesFound(search)).toEqual(expected);
    });

    it.each([
      ['(jr.)', ['Ñandú (Jr.)']],
      ['.*', []],
      ['^fake', []],
      ['prueba|nandu', []],
      ['[a-z]', []],
      ['(', ['Ñandú (Jr.)']],
      ['\\', []],
      ['$', []],
      ['a{1}', []],
      ['jugador\u0000dos', ['Prueba Dos']],
    ])('takes %j literally, never as a pattern', async (search, expected) => {
      expect(await lastNamesFound(search)).toEqual(expected);
    });
  });

  describe('league filter', () => {
    it('does not find or update a player of another league', async () => {
      const ofB = await create({}, LEAGUE_B);

      expect(await repository.findById(LEAGUE_A, ofB.id)).toBeNull();
      expect(await repository.update(LEAGUE_A, ofB.id, ofB.revision, { bats: 'left' })).toBeNull();
      expect(await repository.findById(LEAGUE_B, ofB.id)).toEqual(ofB);
    });
  });

  describe('records and updates', () => {
    it('creates at revision 1 and returns no internal field', async () => {
      const created = await create();

      expect(created.revision).toBe(1);
      expect(Object.keys(created).sort()).toEqual([
        'bats',
        'createdAt',
        'firstName',
        'id',
        'lastName',
        'leagueId',
        'revision',
        'throws',
        'updatedAt',
      ]);
    });

    it('changes and removes fields, and adds one to the revision', async () => {
      const created = await create();

      const updated = await repository.update(LEAGUE_A, created.id, 1, { lastName: 'Cambiado', bats: null });

      expect(updated).toMatchObject({ firstName: 'Jugador', lastName: 'Cambiado', throws: 'right', revision: 2 });
      expect(updated).not.toHaveProperty('bats');
      expect(await storedOf(created.id)).not.toHaveProperty('bats');
    });

    it('writes nothing for a revision that is no longer the stored one', async () => {
      const created = await create();
      const latest = await repository.update(LEAGUE_A, created.id, 1, { lastName: 'Primero' });

      const stale = await repository.update(LEAGUE_A, created.id, 1, { lastName: 'Segundo' });

      expect(stale).toBeNull();
      expect(await repository.findById(LEAGUE_A, created.id)).toEqual(latest);
    });

    it('rejects a name over the limit with a Mongoose ValidationError on create and on update', async () => {
      const created = await create();
      const lastName = 'x'.repeat(81);

      await expect(create({ lastName })).rejects.toMatchObject({ name: 'ValidationError' });
      await expect(repository.update(LEAGUE_A, created.id, 1, { lastName })).rejects.toMatchObject({
        name: 'ValidationError',
      });
    });
  });
});
