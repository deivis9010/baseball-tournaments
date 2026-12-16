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
import { Venue } from '../../../../src/modules/venues/schemas/venue.schema';
import { VenuesModule } from '../../../../src/modules/venues/venues.module';
import { VenuesRepository } from '../../../../src/modules/venues/venues.repository';
import type { CreateVenueData, CreateVenueInput } from '../../../../src/modules/venues/venues.types';
import { buildVenueInput } from '../../../builders/venue.builder';

/** Fake roles: the repository must not depend on the league's real roles. */
const FAKE_ROLES = { roles: ['roleA'], adminRoles: ['roleA'] };
const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();

function buildData(overrides: Partial<CreateVenueInput> = {}, leagueId = LEAGUE_A): CreateVenueData {
  return { ...buildVenueInput(overrides), leagueId };
}

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('VenuesRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let venueModel: Model<Venue>;
  let repository: VenuesRepository;

  async function storedOf(id: string): Promise<Record<string, unknown> | null> {
    return venueModel.collection.findOne({ _id: new Types.ObjectId(id) });
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, OrganizationsModule.forRoot(FAKE_ROLES), VenuesModule],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    venueModel = moduleRef.get<Model<Venue>>(getModelToken(Venue.name));
    repository = moduleRef.get(VenuesRepository);
    await venueModel.syncIndexes();
  });

  beforeEach(async () => {
    await venueModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  describe('name index and collation', () => {
    it('builds a unique { leagueId, name } index with NAME_COLLATION', async () => {
      const indexes = await venueModel.collection.indexes();

      const byName = indexes.find((index) => index.name === 'leagueId_1_name_1');
      expect(byName).toMatchObject({ key: { leagueId: 1, name: 1 }, unique: true });
      expect(byName?.collation).toMatchObject({ locale: NAME_COLLATION.locale, strength: NAME_COLLATION.strength });
    });

    it('rejects a name that differs only in case in the same league', async () => {
      await repository.create(buildData({ name: 'Parque Las Américas' }));

      const error = await errorOf(repository.create(buildData({ name: 'PARQUE LAS AMÉRICAS' })));

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['leagueId', 'name'] });
    });

    it('allows a name that differs by an accent, and the same name in another league', async () => {
      await repository.create(buildData({ name: 'Parque Las Américas' }));

      const unaccented = await repository.create(buildData({ name: 'Parque Las Americas' }));
      const inB = await repository.create(buildData({ name: 'PARQUE LAS AMÉRICAS' }, LEAGUE_B));

      expect(unaccented.name).toBe('Parque Las Americas');
      expect(inB.leagueId).toBe(LEAGUE_B);
    });

    it('rejects a rename to a name that differs only in case', async () => {
      await repository.create(buildData({ name: 'Fake Field' }));
      const other = await repository.create(buildData());

      const error = await errorOf(repository.update(LEAGUE_A, other.id, { name: 'FAKE FIELD' }));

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
    it('does not find or update a venue of another league', async () => {
      const ofB = await repository.create(buildData({}, LEAGUE_B));

      expect(await repository.findById(LEAGUE_A, ofB.id)).toBeNull();
      expect(await repository.update(LEAGUE_A, ofB.id, { active: false })).toBeNull();
      expect(await repository.findById(LEAGUE_B, ofB.id)).toEqual(ofB);
    });

    it('pages only the venues of the league, ordered by name, filtered by active', async () => {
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
    it('creates an active venue whose location has no _id and returns only public fields', async () => {
      const created = await repository.create(buildData({ location: { latitude: 0, longitude: 0 } }));

      const stored = await storedOf(created.id);
      expect(created).toMatchObject({ active: true, location: { latitude: 0, longitude: 0 } });
      expect(stored?.location).toStrictEqual({ latitude: 0, longitude: 0 });
      expect(Object.keys(created).sort()).toEqual([
        'active',
        'address',
        'createdAt',
        'id',
        'leagueId',
        'location',
        'name',
        'updatedAt',
      ]);
    });

    it('creates a venue without address or location', async () => {
      const created = await repository.create({ leagueId: LEAGUE_A, name: 'Fake Bare' });

      const stored = await storedOf(created.id);
      expect(created).not.toHaveProperty('address');
      expect(created).not.toHaveProperty('location');
      expect(stored).not.toHaveProperty('location');
    });

    it('removes address and location with $unset when the update sets them to null', async () => {
      const created = await repository.create(buildData());

      const updated = await repository.update(LEAGUE_A, created.id, { address: null, location: null });

      const stored = await storedOf(created.id);
      expect(updated).not.toHaveProperty('address');
      expect(updated).not.toHaveProperty('location');
      expect(stored).not.toHaveProperty('address');
      expect(stored).not.toHaveProperty('location');
    });

    it('replaces the whole location and leaves the absent fields unchanged', async () => {
      const created = await repository.create(buildData());

      const updated = await repository.update(LEAGUE_A, created.id, { location: { latitude: -12.5, longitude: 45 } });

      expect(updated).toMatchObject({
        name: created.name,
        address: created.address,
        active: true,
        location: { latitude: -12.5, longitude: 45 },
      });
      expect((await storedOf(created.id))?.location).toStrictEqual({ latitude: -12.5, longitude: 45 });
    });

    it('rejects an out-of-range coordinate with a Mongoose ValidationError on create and on update', async () => {
      const created = await repository.create(buildData());

      const onCreate = await errorOf(repository.create(buildData({ location: { latitude: 91, longitude: 0 } })));
      const onUpdate = await errorOf(
        repository.update(LEAGUE_A, created.id, { location: { latitude: 0, longitude: -181 } }),
      );

      expect(onCreate).toMatchObject({ name: 'ValidationError' });
      expect(onUpdate).toMatchObject({ name: 'ValidationError' });
    });
  });
});
