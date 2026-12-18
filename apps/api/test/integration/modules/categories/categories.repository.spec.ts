import { CATEGORY_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { ClockModule } from '../../../../src/common/time/clock.module';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { OrganizationsModule } from '../../../../src/core/organizations/organizations.module';
import { CategoriesModule } from '../../../../src/modules/categories/categories.module';
import { CategoriesRepository } from '../../../../src/modules/categories/categories.repository';
import type { CreateCategoryData, CreateCategoryInput } from '../../../../src/modules/categories/categories.types';
import { Category } from '../../../../src/modules/categories/schemas/category.schema';
import { NAME_COLLATION } from '../../../../src/modules/league/name-collation';
import { buildCategoryInput } from '../../../builders/category.builder';

/** Fake roles: the repository must not depend on the league's real roles. */
const FAKE_ROLES = { roles: ['roleA'], adminRoles: ['roleA'] };
const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();

function buildData(overrides: Partial<CreateCategoryInput> = {}, leagueId = LEAGUE_A): CreateCategoryData {
  return { ...buildCategoryInput(overrides), leagueId };
}

/** A category without slug: the builder gives one by default. */
function withoutSlug(leagueId = LEAGUE_A): CreateCategoryData {
  const { slug: _slug, ...rest } = buildData({}, leagueId);
  return rest;
}

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('CategoriesRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let categoryModel: Model<Category>;
  let repository: CategoriesRepository;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        AppConfigModule,
        ClockModule,
        DatabaseModule,
        OrganizationsModule.forRoot(FAKE_ROLES),
        CategoriesModule,
      ],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    categoryModel = moduleRef.get<Model<Category>>(getModelToken(Category.name));
    repository = moduleRef.get(CategoriesRepository);
    await categoryModel.syncIndexes();
  });

  beforeEach(async () => {
    await categoryModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  describe('indexes', () => {
    it('has a unique index on name and a unique partial index on slug, both inside the league', async () => {
      const indexes = await categoryModel.listIndexes();

      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: { leagueId: 1, name: 1 }, unique: true }),
          expect.objectContaining({
            key: { leagueId: 1, slug: 1 },
            unique: true,
            partialFilterExpression: { slug: { $exists: true } },
          }),
        ]),
      );
    });

    it('allows two categories without slug in one league', async () => {
      await repository.create(withoutSlug());

      const second = await repository.create(withoutSlug());

      expect(second).not.toHaveProperty('slug');
      expect(await categoryModel.countDocuments({ leagueId: LEAGUE_A }).exec()).toBe(2);
    });

    it('rejects the same slug twice in one league with a DuplicateKeyError on the slug index', async () => {
      await repository.create(buildData({ slug: 'fake-shared' }));

      const error = await errorOf(repository.create(buildData({ slug: 'fake-shared' })));

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['leagueId', 'slug'] });
    });

    it('rejects the same name twice in one league with a DuplicateKeyError on the name index', async () => {
      await repository.create(buildData({ name: 'Fake Shared' }));

      const error = await errorOf(repository.create(buildData({ name: 'Fake Shared' })));

      expect(error).toMatchObject({ fields: ['leagueId', 'name'] });
    });

    it('allows the same name and slug in another league', async () => {
      await repository.create(buildData({ name: 'Fake Shared', slug: 'fake-shared' }));

      const inB = await repository.create(buildData({ name: 'Fake Shared', slug: 'fake-shared' }, LEAGUE_B));

      expect(inB).toMatchObject({ leagueId: LEAGUE_B, name: 'Fake Shared', slug: 'fake-shared' });
    });

    it('rejects a duplicate slug on update', async () => {
      await repository.create(buildData({ slug: 'fake-taken' }));
      const other = await repository.create(buildData());

      const error = await errorOf(repository.update(LEAGUE_A, other.id, { slug: 'fake-taken' }));

      expect(error).toBeInstanceOf(DuplicateKeyError);
    });
  });

  describe('name collation', () => {
    it('builds the name index with NAME_COLLATION and leaves the slug index binary', async () => {
      const indexes = await categoryModel.collection.indexes();

      const byName = indexes.find((index) => index.name === 'leagueId_1_name_1');
      const bySlug = indexes.find((index) => index.name === 'leagueId_1_slug_1');
      expect(byName?.collation).toMatchObject({
        locale: NAME_COLLATION.locale,
        strength: NAME_COLLATION.strength,
      });
      expect(bySlug).toBeDefined();
      expect(bySlug?.collation).toBeUndefined();
    });

    it('rejects a name that differs only in case in the same league', async () => {
      await repository.create(buildData({ name: 'Fake Aluminio' }));

      const error = await errorOf(repository.create(buildData({ name: 'FAKE ALUMINIO' })));

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['leagueId', 'name'] });
    });

    it('rejects a rename to a name that differs only in case', async () => {
      await repository.create(buildData({ name: 'Fake Aluminio' }));
      const other = await repository.create(buildData());

      const error = await errorOf(repository.update(LEAGUE_A, other.id, { name: 'fake aluminio' }));

      expect(error).toMatchObject({ fields: ['leagueId', 'name'] });
    });

    it('lets a category change only the case of its own name', async () => {
      const created = await repository.create(buildData({ name: 'Fake Aluminio' }));

      const updated = await repository.update(LEAGUE_A, created.id, { name: 'FAKE ALUMINIO' });

      expect(updated?.name).toBe('FAKE ALUMINIO');
    });

    it('allows a name that differs by an accent, and the same name in another league', async () => {
      await repository.create(buildData({ name: 'Fake Aluminio' }));

      const accented = await repository.create(buildData({ name: 'Fake Alumínio' }));
      const inB = await repository.create(buildData({ name: 'FAKE ALUMINIO' }, LEAGUE_B));

      expect(accented.name).toBe('Fake Alumínio');
      expect(inB.leagueId).toBe(LEAGUE_B);
    });

    it('still reports a duplicate slug, not the name, when only the slug repeats', async () => {
      await repository.create(buildData({ name: 'Fake Aluminio', slug: 'fake-shared' }));

      const error = await errorOf(repository.create(buildData({ name: 'Fake Madera', slug: 'fake-shared' })));

      expect(error).toMatchObject({ fields: ['leagueId', 'slug'] });
    });

    it('sorts the list ignoring case, in Spanish order', async () => {
      const zeta = await repository.create(buildData({ name: 'zeta' }));
      const beta = await repository.create(buildData({ name: 'Beta' }));
      const alfa = await repository.create(buildData({ name: 'alfa' }));
      const enie = await repository.create(buildData({ name: 'Ñandú' }));
      const ene = await repository.create(buildData({ name: 'nube' }));

      const page = await repository.findPage(LEAGUE_A, {}, { page: 1, limit: 10 });

      expect(page.items.map((item) => item.name)).toEqual([alfa, beta, ene, enie, zeta].map((item) => item.name));
    });
  });

  describe('league filter', () => {
    it('does not find, update or delete a category of another league', async () => {
      const ofB = await repository.create(buildData({}, LEAGUE_B));

      expect(await repository.findById(LEAGUE_A, ofB.id)).toBeNull();
      expect(await repository.update(LEAGUE_A, ofB.id, { active: false })).toBeNull();
      expect(await repository.delete(LEAGUE_A, ofB.id)).toBe(false);
      expect(await repository.findById(LEAGUE_B, ofB.id)).toEqual(ofB);
    });

    it('pages only the categories of the league, ordered by name, filtered by active', async () => {
      const wood = await repository.create(buildData({ name: 'Fake Wood' }));
      const aluminum = await repository.create(buildData({ name: 'Fake Aluminum' }));
      const inactive = await repository.create(buildData({ name: 'Fake Infantil' }));
      const deactivated = await repository.update(LEAGUE_A, inactive.id, { active: false });
      await repository.create(buildData({ name: 'Fake Other League' }, LEAGUE_B));

      const all = await repository.findPage(LEAGUE_A, {}, { page: 1, limit: 10 });
      const active = await repository.findPage(LEAGUE_A, { active: true }, { page: 1, limit: 10 });
      const onlyInactive = await repository.findPage(LEAGUE_A, { active: false }, { page: 1, limit: 10 });

      expect(all).toEqual({ items: [aluminum, deactivated, wood], total: 3 });
      expect(active).toEqual({ items: [aluminum, wood], total: 2 });
      expect(onlyInactive).toEqual({ items: [deactivated], total: 1 });
    });

    it('returns the requested page with the total of the league', async () => {
      await repository.create(buildData({ name: 'Fake A' }));
      const second = await repository.create(buildData({ name: 'Fake B' }));
      await repository.create(buildData({ name: 'Fake C' }));

      const page = await repository.findPage(LEAGUE_A, {}, { page: 2, limit: 1 });

      expect(page).toEqual({ items: [second], total: 3 });
    });
  });

  describe('records', () => {
    it('creates an active category with revision 0 that never leaves the repository', async () => {
      const created = await repository.create(buildData());

      const stored = await categoryModel.collection.findOne({ _id: new Types.ObjectId(created.id) });
      expect(created.active).toBe(true);
      expect(stored).toMatchObject({ revision: 0, active: true });
      expect(Object.keys(created).sort()).toEqual([
        'active',
        'createdAt',
        'description',
        'id',
        'leagueId',
        'name',
        'slug',
        'updatedAt',
      ]);
    });

    it('removes slug and description when the update sets them to null', async () => {
      const created = await repository.create(buildData());

      const updated = await repository.update(LEAGUE_A, created.id, { slug: null, description: null });

      const stored = await categoryModel.collection.findOne({ _id: new Types.ObjectId(created.id) });
      expect(updated).not.toHaveProperty('slug');
      expect(updated).not.toHaveProperty('description');
      expect(stored).not.toHaveProperty('slug');
      expect(stored).not.toHaveProperty('description');
    });

    it('lets two categories whose slug was removed coexist under the partial slug index', async () => {
      const first = await repository.create(buildData());
      const second = await repository.create(buildData());
      await repository.update(LEAGUE_A, first.id, { slug: null });

      const updated = await repository.update(LEAGUE_A, second.id, { slug: null });

      expect(updated).not.toHaveProperty('slug');
      expect(await categoryModel.collection.countDocuments({ slug: { $exists: true } })).toBe(0);
    });

    it('leaves the fields absent from the update unchanged', async () => {
      const created = await repository.create(buildData());

      const updated = await repository.update(LEAGUE_A, created.id, { active: false });

      expect(updated).toMatchObject({
        name: created.name,
        slug: created.slug,
        description: created.description,
        active: false,
      });
    });

    it('counts the name in code points: stores 60 emoji (120 UTF-16 units) on create and update', async () => {
      const name = '\u{1F600}'.repeat(CATEGORY_LIMITS.name.maxLength);
      const created = await repository.create(buildData({ name }));

      expect(created.name).toBe(name);

      const other = await repository.create(buildData());
      const updated = await repository.update(LEAGUE_A, other.id, { name: `${'\u2764\uFE0F'.repeat(29)}xy` });

      expect(updated?.name).toBe(`${'\u2764\uFE0F'.repeat(29)}xy`);
    });

    it('rejects 61 code points with the maxLength kind on create and update', async () => {
      const tooLong = '\u{1F600}'.repeat(CATEGORY_LIMITS.name.maxLength + 1);
      const created = await repository.create(buildData());

      const onCreate = await errorOf(repository.create(buildData({ name: tooLong })));
      const onUpdate = await errorOf(repository.update(LEAGUE_A, created.id, { name: tooLong }));

      expect(onCreate).toMatchObject({ name: 'ValidationError', errors: { name: { kind: 'maxLength' } } });
      expect(onUpdate).toMatchObject({ name: 'ValidationError', errors: { name: { kind: 'maxLength' } } });
    });

    it('never stores an empty description, with the minLength kind', async () => {
      const error = await errorOf(repository.create(buildData({ description: '' })));

      expect(error).toMatchObject({ name: 'ValidationError', errors: { description: { kind: 'minLength' } } });
    });

    it('rejects a malformed slug with a Mongoose ValidationError', async () => {
      const error = await errorOf(repository.create(buildData({ slug: 'Fake Slug' })));

      expect(error).toMatchObject({ name: 'ValidationError', errors: { slug: { kind: 'regexp' } } });
    });

    it('deletes a category of the league', async () => {
      const created = await repository.create(buildData());

      expect(await repository.delete(LEAGUE_A, created.id)).toBe(true);
      expect(await repository.findById(LEAGUE_A, created.id)).toBeNull();
    });
  });
});
