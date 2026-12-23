import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { ClockModule } from '../../../../src/common/time/clock.module';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { OrganizationsModule } from '../../../../src/core/organizations/organizations.module';
import { NAME_COLLATION } from '../../../../src/modules/league/name-collation';
import { Team } from '../../../../src/modules/teams/schemas/team.schema';
import { TeamsModule } from '../../../../src/modules/teams/teams.module';
import { TeamsRepository } from '../../../../src/modules/teams/teams.repository';
import type { CreateTeamData, CreateTeamInput } from '../../../../src/modules/teams/teams.types';
import { buildTeamInput } from '../../../builders/team.builder';

/** Fake roles: the repository must not depend on the league's real roles. */
const FAKE_ROLES = { roles: ['roleA'], adminRoles: ['roleA'] };
const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();

function buildData(overrides: Partial<CreateTeamInput> = {}, leagueId = LEAGUE_A): CreateTeamData {
  return { ...buildTeamInput(overrides), leagueId };
}

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('TeamsRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let teamModel: Model<Team>;
  let repository: TeamsRepository;

  async function storedOf(id: string): Promise<Record<string, unknown> | null> {
    return teamModel.collection.findOne({ _id: new Types.ObjectId(id) });
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, OrganizationsModule.forRoot(FAKE_ROLES), TeamsModule],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    teamModel = moduleRef.get<Model<Team>>(getModelToken(Team.name));
    repository = moduleRef.get(TeamsRepository);
    await teamModel.syncIndexes();
  });

  beforeEach(async () => {
    await teamModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  describe('name index and collation', () => {
    it('builds a unique { leagueId, name } index with NAME_COLLATION', async () => {
      const indexes = await teamModel.collection.indexes();

      const byName = indexes.find((index) => index.name === 'leagueId_1_name_1');
      expect(byName).toMatchObject({ key: { leagueId: 1, name: 1 }, unique: true });
      expect(byName?.collation).toMatchObject({ locale: NAME_COLLATION.locale, strength: NAME_COLLATION.strength });
    });

    it('rejects a name that differs only in case in the same league', async () => {
      await repository.create(buildData({ name: 'Leones' }));

      const error = await errorOf(repository.create(buildData({ name: 'LEONES' })));

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['leagueId', 'name'] });
    });

    it('allows a name that differs by an accent, and the same name in another league', async () => {
      await repository.create(buildData({ name: 'León' }));

      const unaccented = await repository.create(buildData({ name: 'Leon' }));
      const inB = await repository.create(buildData({ name: 'LEÓN' }, LEAGUE_B));

      expect(unaccented.name).toBe('Leon');
      expect(inB.leagueId).toBe(LEAGUE_B);
    });

    it('rejects a rename to a name that differs only in case', async () => {
      await repository.create(buildData({ name: 'Fake Lions' }));
      const other = await repository.create(buildData());

      const error = await errorOf(repository.update(LEAGUE_A, other.id, { name: 'FAKE LIONS' }));

      expect(error).toMatchObject({ fields: ['leagueId', 'name'] });
    });

    it('sorts the list ignoring case, in Spanish order', async () => {
      const zeta = await repository.create(buildData({ name: 'zeta' }));
      const beta = await repository.create(buildData({ name: 'Beta' }));
      const enie = await repository.create(buildData({ name: 'Ñandú' }));
      const ene = await repository.create(buildData({ name: 'nube' }));

      const page = await repository.findPage(LEAGUE_A, {}, { page: 1, limit: 10 });

      expect(page.items.map((item) => item.name)).toEqual([beta, ene, enie, zeta].map((item) => item.name));
    });
  });

  describe('slug index', () => {
    it('builds a unique { leagueId, slug } index without collation', async () => {
      const indexes = await teamModel.collection.indexes();

      const bySlug = indexes.find((index) => index.name === 'leagueId_1_slug_1');
      expect(bySlug).toMatchObject({ key: { leagueId: 1, slug: 1 }, unique: true });
      expect(bySlug).not.toHaveProperty('collation');
    });

    it('rejects a duplicate slug in the same league, also on update', async () => {
      await repository.create(buildData({ slug: 'fake-lions' }));
      const other = await repository.create(buildData());

      const onCreate = await errorOf(repository.create(buildData({ slug: 'fake-lions' })));
      const onUpdate = await errorOf(repository.update(LEAGUE_A, other.id, { slug: 'fake-lions' }));

      expect(onCreate).toMatchObject({ fields: ['leagueId', 'slug'] });
      expect(onUpdate).toMatchObject({ fields: ['leagueId', 'slug'] });
    });

    it('allows the same slug in another league', async () => {
      await repository.create(buildData({ slug: 'fake-lions' }));

      const inB = await repository.create(buildData({ slug: 'fake-lions' }, LEAGUE_B));

      expect(inB.slug).toBe('fake-lions');
    });
  });

  describe('league filter', () => {
    it('does not find or update a team of another league', async () => {
      const ofB = await repository.create(buildData({}, LEAGUE_B));

      expect(await repository.findById(LEAGUE_A, ofB.id)).toBeNull();
      expect(await repository.update(LEAGUE_A, ofB.id, { active: false })).toBeNull();
      expect(await repository.findById(LEAGUE_B, ofB.id)).toEqual(ofB);
    });

    it('pages only the teams of the league, ordered by name, filtered by active', async () => {
      const second = await repository.create(buildData({ name: 'Fake B' }));
      const first = await repository.create(buildData({ name: 'Fake A' }));
      const inactive = await repository.create(buildData({ name: 'Fake C' }));
      const deactivated = await repository.update(LEAGUE_A, inactive.id, { active: false });
      await repository.create(buildData({ name: 'Fake Other League' }, LEAGUE_B));

      const all = await repository.findPage(LEAGUE_A, {}, { page: 1, limit: 10 });
      const active = await repository.findPage(LEAGUE_A, { active: true }, { page: 1, limit: 10 });
      const onlyInactive = await repository.findPage(LEAGUE_A, { active: false }, { page: 1, limit: 10 });
      const pageTwo = await repository.findPage(LEAGUE_A, {}, { page: 2, limit: 1 });

      expect(all).toEqual({ items: [first, second, deactivated], total: 3 });
      expect(active).toEqual({ items: [first, second], total: 2 });
      expect(onlyInactive).toEqual({ items: [deactivated], total: 1 });
      expect(pageTwo).toEqual({ items: [second], total: 3 });
    });
  });

  describe('records', () => {
    it('creates an active team whose colors have no _id and returns only public fields', async () => {
      const created = await repository.create(buildData({ colors: { primary: '#aabbcc', secondary: '#001122' } }));

      const stored = await storedOf(created.id);
      expect(created).toMatchObject({ active: true, colors: { primary: '#aabbcc', secondary: '#001122' } });
      expect(stored?.colors).toStrictEqual({ primary: '#aabbcc', secondary: '#001122' });
      expect(Object.keys(created).sort()).toEqual([
        'active',
        'colors',
        'createdAt',
        'id',
        'leagueId',
        'name',
        'slug',
        'updatedAt',
      ]);
    });

    it('stores colors in lowercase even when the input is not', async () => {
      const created = await repository.create(buildData({ colors: { primary: '#AABBCC' } }));

      expect((await storedOf(created.id))?.colors).toStrictEqual({ primary: '#aabbcc' });
    });

    it('replaces the whole colors object, removing an omitted secondary', async () => {
      const created = await repository.create(buildData({ colors: { primary: '#aabbcc', secondary: '#001122' } }));

      const updated = await repository.update(LEAGUE_A, created.id, { colors: { primary: '#ffffff' } });

      expect(updated).toMatchObject({ name: created.name, slug: created.slug, colors: { primary: '#ffffff' } });
      expect(updated?.colors).not.toHaveProperty('secondary');
      expect((await storedOf(created.id))?.colors).toStrictEqual({ primary: '#ffffff' });
    });

    it('rejects an invalid color or slug with a Mongoose ValidationError on create and on update', async () => {
      const created = await repository.create(buildData());

      const onCreate = await errorOf(repository.create(buildData({ colors: { primary: 'red' } })));
      const onUpdate = await errorOf(repository.update(LEAGUE_A, created.id, { slug: 'Fake Slug' }));

      expect(onCreate).toMatchObject({ name: 'ValidationError' });
      expect(onUpdate).toMatchObject({ name: 'ValidationError' });
    });
  });

  describe('locks and lookups', () => {
    it('increases revision without moving updatedAt and returns the public record', async () => {
      const created = await repository.create(buildData());

      const locked = await repository.bumpRevision(LEAGUE_A, created.id);

      expect(locked).toEqual(created);
      expect((await storedOf(created.id))?.revision).toBe(1);
    });

    it('does not lock a team of another league', async () => {
      const ofB = await repository.create(buildData({}, LEAGUE_B));

      expect(await repository.bumpRevision(LEAGUE_A, ofB.id)).toBeNull();
      expect((await storedOf(ofB.id))?.revision).toBe(0);
    });

    it('finds the teams of the league by id and leaves the others out', async () => {
      const first = await repository.create(buildData());
      const second = await repository.create(buildData());
      const ofB = await repository.create(buildData({}, LEAGUE_B));

      const found = await repository.findByIds(LEAGUE_A, [first.id, second.id, ofB.id]);
      const none = await repository.findByIds(LEAGUE_A, []);

      expect(found.map(({ id }) => id).sort()).toEqual([first.id, second.id].sort());
      expect(none).toEqual([]);
    });
  });
});
