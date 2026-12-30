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
import { Umpire } from '../../../../src/modules/umpires/schemas/umpire.schema';
import { UmpiresModule } from '../../../../src/modules/umpires/umpires.module';
import { UmpiresRepository } from '../../../../src/modules/umpires/umpires.repository';
import type { CreateUmpireData, CreateUmpireInput } from '../../../../src/modules/umpires/umpires.types';
import { buildUmpireInput } from '../../../builders/umpire.builder';

/** Fake roles: the repository must not depend on the league's real roles. */
const FAKE_ROLES = { roles: ['roleA'], adminRoles: ['roleA'] };
const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();

function buildData(overrides: Partial<CreateUmpireInput> = {}, leagueId = LEAGUE_A): CreateUmpireData {
  return { ...buildUmpireInput(overrides), leagueId };
}

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('UmpiresRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let umpireModel: Model<Umpire>;
  let repository: UmpiresRepository;

  async function storedOf(id: string): Promise<Record<string, unknown> | null> {
    return umpireModel.collection.findOne({ _id: new Types.ObjectId(id) });
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, OrganizationsModule.forRoot(FAKE_ROLES), UmpiresModule],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    umpireModel = moduleRef.get<Model<Umpire>>(getModelToken(Umpire.name));
    repository = moduleRef.get(UmpiresRepository);
    await umpireModel.syncIndexes();
  });

  beforeEach(async () => {
    await umpireModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  describe('name index and collation', () => {
    it('builds a unique { leagueId, name } index with NAME_COLLATION', async () => {
      const indexes = await umpireModel.collection.indexes();

      const byName = indexes.find((index) => index.name === 'leagueId_1_name_1');
      expect(byName).toMatchObject({ key: { leagueId: 1, name: 1 }, unique: true });
      expect(byName?.collation).toMatchObject({ locale: NAME_COLLATION.locale, strength: NAME_COLLATION.strength });
    });

    it('rejects a name that differs only in case in the same league', async () => {
      await repository.create(buildData({ name: 'Fake Úmpire Uno' }));

      const error = await errorOf(repository.create(buildData({ name: 'FAKE ÚMPIRE UNO' })));

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['leagueId', 'name'] });
    });

    it('allows a name that differs by an accent, and the same name in another league', async () => {
      await repository.create(buildData({ name: 'Fake Úmpire Uno' }));

      const unaccented = await repository.create(buildData({ name: 'Fake Umpire Uno' }));
      const inB = await repository.create(buildData({ name: 'FAKE ÚMPIRE UNO' }, LEAGUE_B));

      expect(unaccented.name).toBe('Fake Umpire Uno');
      expect(inB.leagueId).toBe(LEAGUE_B);
    });

    it('rejects a rename to a name that differs only in case', async () => {
      await repository.create(buildData({ name: 'Fake Umpire Dos' }));
      const other = await repository.create(buildData());

      const error = await errorOf(repository.update(LEAGUE_A, other.id, { name: 'FAKE UMPIRE DOS' }));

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

  describe('league filter', () => {
    it('does not find, update or lock an umpire of another league', async () => {
      const ofB = await repository.create(buildData({}, LEAGUE_B));

      expect(await repository.findById(LEAGUE_A, ofB.id)).toBeNull();
      expect(await repository.update(LEAGUE_A, ofB.id, { active: false })).toBeNull();
      expect(await repository.bumpRevision(LEAGUE_A, ofB.id)).toBeNull();
      expect(await repository.findById(LEAGUE_B, ofB.id)).toEqual(ofB);
      expect((await storedOf(ofB.id))?.revision).toBe(0);
    });

    it('finds the umpires of the league among the ids, active or not, and none of another league', async () => {
      const active = await repository.create(buildData({ name: 'Fake A' }));
      const inactive = await repository.create(buildData({ name: 'Fake B' }));
      const deactivated = await repository.update(LEAGUE_A, inactive.id, { active: false });
      const ofB = await repository.create(buildData({ name: 'Fake A' }, LEAGUE_B));

      const found = await repository.findByIds(LEAGUE_A, [active.id, inactive.id, ofB.id]);
      const none = await repository.findByIds(LEAGUE_A, []);

      expect([...found].sort((x, y) => x.name.localeCompare(y.name))).toEqual([active, deactivated]);
      expect(none).toEqual([]);
    });

    it('pages only the umpires of the league, ordered by name, filtered by active', async () => {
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
    it('creates an active umpire with revision 0 and returns only public fields', async () => {
      const created = await repository.create(buildData());

      const stored = await storedOf(created.id);
      expect(created.active).toBe(true);
      expect(stored?.revision).toBe(0);
      expect(Object.keys(created).sort()).toEqual(['active', 'createdAt', 'id', 'leagueId', 'name', 'updatedAt']);
    });

    it('increases only the revision with bumpRevision and never returns it', async () => {
      const created = await repository.create(buildData());

      const locked = await repository.bumpRevision(LEAGUE_A, created.id);

      const stored = await storedOf(created.id);
      expect(stored).toMatchObject({ revision: 1, name: created.name, active: true });
      expect(locked).not.toHaveProperty('revision');
    });

    it('rejects a name over the limit with a Mongoose ValidationError on update', async () => {
      const created = await repository.create(buildData());

      const error = await errorOf(repository.update(LEAGUE_A, created.id, { name: 'x'.repeat(81) }));

      expect(error).toMatchObject({ name: 'ValidationError' });
    });
  });
});
