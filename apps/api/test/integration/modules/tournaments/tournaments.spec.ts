import { DEFAULT_TOURNAMENT_SETTINGS } from '@baseball-tournaments/contracts/baseball';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { ClockModule } from '../../../../src/common/time/clock.module';
import type { AuditContext } from '../../../../src/core/audit-log/audit-actor';
import { AuditLog } from '../../../../src/core/audit-log/schemas/audit-log.schema';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { OrganizationsModule } from '../../../../src/core/organizations/organizations.module';
import { OrganizationsService } from '../../../../src/core/organizations/organizations.service';
import { Organization } from '../../../../src/core/organizations/schemas/organization.schema';
import { CategoriesRepository } from '../../../../src/modules/categories/categories.repository';
import { CategoriesService } from '../../../../src/modules/categories/categories.service';
import { CATEGORY_USAGE, type CategoryUsage } from '../../../../src/modules/categories/category-usage';
import { Category } from '../../../../src/modules/categories/schemas/category.schema';
import { NAME_COLLATION } from '../../../../src/modules/league/name-collation';
import { SEASON_USAGE, type SeasonUsage } from '../../../../src/modules/seasons/season-usage';
import { Season } from '../../../../src/modules/seasons/schemas/season.schema';
import { SeasonsRepository } from '../../../../src/modules/seasons/seasons.repository';
import { SeasonsService } from '../../../../src/modules/seasons/seasons.service';
import { Tournament } from '../../../../src/modules/tournaments/schemas/tournament.schema';
import { TournamentsModule } from '../../../../src/modules/tournaments/tournaments.module';
import { TournamentsRepository } from '../../../../src/modules/tournaments/tournaments.repository';
import { TournamentsService } from '../../../../src/modules/tournaments/tournaments.service';
import type {
  CreateTournamentData,
  CreateTournamentInput,
} from '../../../../src/modules/tournaments/tournaments.types';
import { buildCategoryInput } from '../../../builders/category.builder';
import { buildOrganizationInput } from '../../../builders/organization.builder';
import { buildSeasonInput } from '../../../builders/season.builder';
import { buildTournamentInput, type TournamentReferences } from '../../../builders/tournament.builder';

/** Fake roles: the module must not depend on the league's real roles. */
const FAKE_ROLES = { roles: ['roleA'], adminRoles: ['roleA'] };
const SYSTEM_CONTEXT: AuditContext = { actor: { type: 'system' } };
const ACTOR_ID = new Types.ObjectId().toHexString();
const USER_CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID } };
const REASON = 'Fake reason: agreed by the board';
const LEAGUE_B = new Types.ObjectId().toHexString();

async function errorOf(promise: Promise<unknown>): Promise<unknown> {
  return promise.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

interface Deferred {
  readonly promise: Promise<void>;
  readonly resolve: () => void;
}

/** A promise with its resolve function outside, to coordinate two concurrent transactions. */
function deferred(): Deferred {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

describe('Tournaments (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let tournamentModel: Model<Tournament>;
  let auditLogModel: Model<AuditLog>;
  let seasonModel: Model<Season>;
  let categoryModel: Model<Category>;
  let repository: TournamentsRepository;
  let service: TournamentsService;
  let seasonsRepository: SeasonsRepository;
  let seasonsService: SeasonsService;
  let categoriesRepository: CategoriesRepository;
  let categoriesService: CategoriesService;
  let categoryUsage: CategoryUsage;
  let seasonUsage: SeasonUsage;
  let transactions: TransactionRunner;
  let leagueA: string;
  let references: TournamentReferences;

  async function createReferences(leagueId = leagueA, year = 2026): Promise<TournamentReferences> {
    const season = await seasonsRepository.create({ ...buildSeasonInput({ year }), leagueId });
    const category = await categoriesRepository.create({ ...buildCategoryInput(), leagueId });
    return { seasonId: season.id, categoryId: category.id };
  }

  function buildData(
    overrides: Partial<CreateTournamentInput> = {},
    leagueId = leagueA,
    refs = references,
  ): CreateTournamentData {
    return { ...buildTournamentInput(refs, overrides), leagueId };
  }

  async function revisionOf(model: Model<Season> | Model<Category> | Model<Tournament>, id: string): Promise<unknown> {
    const stored = await model.collection.findOne({ _id: new Types.ObjectId(id) });
    return stored?.revision;
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        AppConfigModule,
        ClockModule,
        DatabaseModule,
        OrganizationsModule.forRoot(FAKE_ROLES),
        TournamentsModule,
      ],
      providers: [TransactionRunner],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    tournamentModel = moduleRef.get<Model<Tournament>>(getModelToken(Tournament.name));
    auditLogModel = moduleRef.get<Model<AuditLog>>(getModelToken(AuditLog.name));
    seasonModel = moduleRef.get<Model<Season>>(getModelToken(Season.name));
    categoryModel = moduleRef.get<Model<Category>>(getModelToken(Category.name));
    repository = moduleRef.get(TournamentsRepository);
    service = moduleRef.get(TournamentsService);
    seasonsRepository = moduleRef.get(SeasonsRepository);
    seasonsService = moduleRef.get(SeasonsService);
    categoriesRepository = moduleRef.get(CategoriesRepository);
    categoriesService = moduleRef.get(CategoriesService);
    categoryUsage = moduleRef.get<CategoryUsage>(CATEGORY_USAGE);
    seasonUsage = moduleRef.get<SeasonUsage>(SEASON_USAGE);
    transactions = moduleRef.get(TransactionRunner);
    // Transactions need the collections to exist; the 409 tests need the unique indexes.
    await Promise.all(
      [Tournament.name, Season.name, Category.name, Organization.name, AuditLog.name].map((name) =>
        moduleRef.get<Model<unknown>>(getModelToken(name)).syncIndexes(),
      ),
    );
    leagueA = (await moduleRef.get(OrganizationsService).createOrganization(buildOrganizationInput(), SYSTEM_CONTEXT))
      .id;
  });

  beforeEach(async () => {
    await Promise.all([tournamentModel.deleteMany({}), seasonModel.deleteMany({}), categoryModel.deleteMany({})]);
    references = await createReferences();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  describe('indexes', () => {
    it('has a unique slug index in the league, a unique name index in the season with NAME_COLLATION and a category index', async () => {
      const indexes = await tournamentModel.listIndexes();

      expect(indexes).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: { leagueId: 1, slug: 1 }, unique: true }),
          expect.objectContaining({
            key: { leagueId: 1, seasonId: 1, name: 1 },
            unique: true,
            collation: expect.objectContaining(NAME_COLLATION) as unknown,
          }),
          expect.objectContaining({ key: { leagueId: 1, categoryId: 1 } }),
        ]),
      );
      expect(indexes).not.toEqual(
        expect.arrayContaining([
          expect.objectContaining({ key: { leagueId: 1, slug: 1 }, collation: expect.anything() as unknown }),
        ]),
      );
    });

    it('rejects the same slug twice in one league with a DuplicateKeyError on the slug index', async () => {
      await repository.create(buildData({ slug: 'fake-slug' }));
      const otherSeason = await createReferences(leagueA, 2027);

      const error = await errorOf(repository.create(buildData({ slug: 'fake-slug' }, leagueA, otherSeason)));

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['leagueId', 'slug'] });
    });

    it('rejects a name that differs only in case in the same season with a DuplicateKeyError on the name index', async () => {
      await repository.create(buildData({ name: 'Torneo Aluminio' }));

      const error = await errorOf(repository.create(buildData({ name: 'TORNEO ALUMINIO' })));

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['leagueId', 'seasonId', 'name'] });
    });

    it('allows the same name in another season, with an accent, and the same slug in another league', async () => {
      await repository.create(buildData({ name: 'Torneo Aluminio', slug: 'fake-shared' }));
      const otherSeason = await createReferences(leagueA, 2027);
      const ofB = await createReferences(LEAGUE_B);

      const sameNameOtherSeason = await repository.create(buildData({ name: 'Torneo Aluminio' }, leagueA, otherSeason));
      const accented = await repository.create(buildData({ name: 'Torneo Alumínio' }));
      const sameSlugInB = await repository.create(buildData({ slug: 'fake-shared' }, LEAGUE_B, ofB));

      expect(sameNameOtherSeason.name).toBe('Torneo Aluminio');
      expect(accented.name).toBe('Torneo Alumínio');
      expect(sameSlugInB.leagueId).toBe(LEAGUE_B);
    });

    describe('season prefix of the collated name index', () => {
      const NAME_INDEX = 'leagueId_1_seasonId_1_name_1';

      function asRecord(value: unknown): Record<string, unknown> | undefined {
        return typeof value === 'object' && value !== null && !Array.isArray(value)
          ? (value as Record<string, unknown>)
          : undefined;
      }

      /** Every stage of a plan, flattened, to find its scans. */
      function stagesOf(plan: unknown): Record<string, unknown>[] {
        const stage = asRecord(plan);
        if (stage === undefined) return [];
        const inputStages: unknown[] = Array.isArray(stage.inputStages) ? (stage.inputStages as unknown[]) : [];
        return [stage, ...[stage.inputStage, ...inputStages].flatMap(stagesOf)];
      }

      /** The stages of the winning plan of a find or an aggregation explain. */
      function winningStagesOf(explained: unknown): Record<string, unknown>[] {
        const root = asRecord(explained);
        const firstStage: unknown = Array.isArray(root?.stages) ? (root.stages as unknown[])[0] : undefined;
        // An aggregation explain nests the planner under its first stage ($cursor).
        const planner = asRecord(root?.queryPlanner) ?? asRecord(asRecord(asRecord(firstStage)?.$cursor)?.queryPlanner);
        const winning = asRecord(planner?.winningPlan);
        return stagesOf(winning?.queryPlan ?? winning);
      }

      /** Many tournaments in other seasons of the league, so a leagueId-only index is the worse plan. */
      async function seedOtherSeasons(): Promise<void> {
        for (const year of ['2027', '2028', '2029']) {
          const refs = await createReferences(leagueA, Number(year));
          for (const day of ['01', '02', '03', '04']) {
            await repository.create(
              buildData(
                { name: `Fake ${year} ${day}`, startsOn: `${year}-03-${day}`, endsOn: `${year}-07-31` },
                leagueA,
                refs,
              ),
            );
          }
        }
        await repository.create(buildData({ name: 'Fake target' }));
      }

      it('serves the season usage check (no collation) with an IXSCAN on the name index, never a COLLSCAN', async () => {
        await seedOtherSeasons();

        const explained: unknown = await tournamentModel
          .exists({ leagueId: leagueA, seasonId: references.seasonId })
          .explain('queryPlanner');

        const stages = winningStagesOf(explained);
        expect(stages.map((stage) => stage.stage)).not.toContain('COLLSCAN');
        expect(stages).toEqual(
          expect.arrayContaining([expect.objectContaining({ stage: 'IXSCAN', indexName: NAME_INDEX })]),
        );
      });

      it('serves the list filtered by season (with NAME_COLLATION) with an IXSCAN on the name index', async () => {
        await seedOtherSeasons();

        const explained: unknown = await tournamentModel
          .find({ leagueId: leagueA, seasonId: references.seasonId })
          .sort({ startsOn: -1, name: 1, _id: 1 })
          .collation(NAME_COLLATION)
          .explain('queryPlanner');

        const stages = winningStagesOf(explained);
        expect(stages.map((stage) => stage.stage)).not.toContain('COLLSCAN');
        expect(stages).toEqual(
          expect.arrayContaining([expect.objectContaining({ stage: 'IXSCAN', indexName: NAME_INDEX })]),
        );
      });

      it('serves the count of the list filtered by season (no collation) with an index, never a COLLSCAN', async () => {
        await seedOtherSeasons();

        // The pipeline the driver's countDocuments sends, with the ObjectIds Mongoose casts to.
        const explained: unknown = await tournamentModel
          .aggregate([
            { $match: { leagueId: new Types.ObjectId(leagueA), seasonId: new Types.ObjectId(references.seasonId) } },
            { $group: { _id: 1, n: { $sum: 1 } } },
          ])
          .explain('queryPlanner');

        const stages = winningStagesOf(explained);
        expect(stages.map((stage) => stage.stage)).not.toContain('COLLSCAN');
        // COUNT_SCAN is an index scan that only counts keys.
        expect(stages).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              stage: expect.stringMatching(/^(IXSCAN|COUNT_SCAN)$/) as unknown,
              indexName: NAME_INDEX,
            }),
          ]),
        );
      });
    });

    it('rejects a rename to a name that differs only in case', async () => {
      await repository.create(buildData({ name: 'Torneo Aluminio' }));
      const other = await repository.create(buildData());

      const error = await errorOf(repository.update(leagueA, other.id, { name: 'torneo aluminio' }));

      expect(error).toMatchObject({ fields: ['leagueId', 'seasonId', 'name'] });
    });
  });

  describe('records', () => {
    it('creates a baseball draft with the default settings and an empty history, only public fields', async () => {
      const created = await repository.create(buildData());

      expect(created).toMatchObject({
        sport: 'baseball',
        status: 'draft',
        settings: DEFAULT_TOURNAMENT_SETTINGS,
        changeHistory: [],
      });
      expect(Object.keys(created).sort()).toEqual([
        'categoryId',
        'changeHistory',
        'createdAt',
        'endsOn',
        'id',
        'leagueId',
        'name',
        'seasonId',
        'settings',
        'slug',
        'sport',
        'startsOn',
        'status',
        'updatedAt',
      ]);
    });

    it('does not share the default settings between tournaments', async () => {
      const first = await repository.create(buildData());
      await tournamentModel.updateOne({ _id: first.id }, { $push: { 'settings.standingsTiebreakers': 'fake' } });

      const second = await repository.create(buildData());

      expect(second.settings.standingsTiebreakers).toEqual([]);
      expect(DEFAULT_TOURNAMENT_SETTINGS.standingsTiebreakers).toEqual([]);
    });

    it('reads optional settings and the change history as stored', async () => {
      const created = await repository.create(buildData());
      const actorId = new Types.ObjectId();
      const at = new Date('2026-02-01T12:00:00.000Z');
      await tournamentModel.updateOne(
        { _id: created.id },
        {
          $set: { 'settings.innings': 7, 'settings.rainMinInnings': 5, 'settings.gameTiebreak.maxExtraInnings': 2 },
          $push: {
            changeHistory: {
              $each: [
                { at, actorId, field: 'innings', from: null, to: 7, reason: 'Fake reason' },
                {
                  at,
                  actorId,
                  field: 'rosterDeadline',
                  from: { days: 2, time: '23:59' },
                  to: [1, 'x'],
                  reason: 'Fake',
                },
                { at, actorId, field: 'retiredSetting', from: 1, to: 2, reason: 'Fake old' },
              ],
            },
          },
        },
      );

      const found = await repository.findById(leagueA, created.id);

      expect(found?.settings).toMatchObject({ innings: 7, rainMinInnings: 5, gameTiebreak: { maxExtraInnings: 2 } });
      expect(found?.changeHistory).toEqual([
        { at, actorId: actorId.toHexString(), field: 'innings', from: null, to: 7, reason: 'Fake reason' },
        {
          at,
          actorId: actorId.toHexString(),
          field: 'rosterDeadline',
          from: { days: 2, time: '23:59' },
          to: [1, 'x'],
          reason: 'Fake',
        },
      ]);
    });

    it.each([
      ['startsOn', '2026-3-1'],
      ['slug', 'Fake Slug'],
      ['name', ''],
    ])('rejects a malformed %s with a Mongoose ValidationError', async (field, value) => {
      const error = await errorOf(repository.create(buildData({ [field]: value })));

      expect(error).toMatchObject({ name: 'ValidationError', errors: { [field]: expect.anything() as unknown } });
    });

    it('updates only the given fields and sets the status', async () => {
      const created = await repository.create(buildData());

      const updated = await repository.update(leagueA, created.id, { endsOn: '2026-12-31' });
      const active = await repository.setStatus(leagueA, created.id, 'active');

      expect(updated).toMatchObject({ name: created.name, startsOn: created.startsOn, endsOn: '2026-12-31' });
      expect(active?.status).toBe('active');
    });
  });

  describe('league filter', () => {
    it('does not find, update, change or delete a tournament of another league', async () => {
      const ofB = await repository.create(buildData({}, LEAGUE_B, await createReferences(LEAGUE_B)));

      expect(await repository.findById(leagueA, ofB.id)).toBeNull();
      expect(await repository.update(leagueA, ofB.id, { name: 'Fake hijacked' })).toBeNull();
      expect(await repository.setStatus(leagueA, ofB.id, 'active')).toBeNull();
      expect(await repository.delete(leagueA, ofB.id)).toBe(false);
      expect(await repository.findById(LEAGUE_B, ofB.id)).toEqual(ofB);
    });

    it('pages only the tournaments of the league, newest start first then by name, with filters', async () => {
      const otherSeason = await createReferences(leagueA, 2027);
      const older = await repository.create(buildData({ name: 'Fake A', startsOn: '2026-01-10' }));
      const lowerB = await repository.create(buildData({ name: 'fake b', startsOn: '2026-05-01' }));
      const upperC = await repository.create(buildData({ name: 'Fake C', startsOn: '2026-05-01' }));
      const newest = await repository.create(
        buildData({ name: 'Fake D', startsOn: '2027-02-01', endsOn: '2027-03-01' }, leagueA, otherSeason),
      );
      const active = await repository.setStatus(leagueA, older.id, 'active');
      await repository.create(buildData({}, LEAGUE_B, await createReferences(LEAGUE_B)));

      const all = await repository.findPage(leagueA, {}, { page: 1, limit: 10 });
      const bySeason = await repository.findPage(leagueA, { seasonId: references.seasonId }, { page: 1, limit: 10 });
      const byCategory = await repository.findPage(
        leagueA,
        { categoryId: otherSeason.categoryId },
        { page: 1, limit: 10 },
      );
      const byStatus = await repository.findPage(leagueA, { status: 'active' }, { page: 1, limit: 10 });
      const second = await repository.findPage(leagueA, {}, { page: 2, limit: 1 });

      expect(all).toEqual({ items: [newest, lowerB, upperC, active], total: 4 });
      expect(bySeason.total).toBe(3);
      expect(byCategory).toEqual({ items: [newest], total: 1 });
      expect(byStatus).toEqual({ items: [active], total: 1 });
      expect(second).toEqual({ items: [lowerB], total: 4 });
    });
  });

  describe('usage ports', () => {
    it('reports the season and category of a tournament as used, only in its league', async () => {
      const unused = await createReferences(leagueA, 2027);
      await repository.create(buildData());

      // One operation at a time: a transaction's session cannot run commands in parallel.
      const answers = await transactions.run(async (session) => [
        await categoryUsage.isInUse(leagueA, references.categoryId, session),
        await seasonUsage.hasTournaments(leagueA, references.seasonId, session),
        await categoryUsage.isInUse(leagueA, unused.categoryId, session),
        await seasonUsage.hasTournaments(leagueA, unused.seasonId, session),
        await categoryUsage.isInUse(LEAGUE_B, references.categoryId, session),
      ]);

      expect(answers).toEqual([true, true, false, false, false]);
    });

    it("sees a tournament written earlier in the same transaction (reads with the caller's session)", async () => {
      const seen = await transactions.run(async (session) => {
        await repository.create(buildData(), session);
        return seasonUsage.hasTournaments(leagueA, references.seasonId, session);
      });

      expect(seen).toBe(true);
    });

    it('makes the category and season deletes answer 409 while a tournament uses them', async () => {
      await repository.create(buildData());

      const categoryError = await errorOf(categoriesService.delete(leagueA, references.categoryId, SYSTEM_CONTEXT));
      const seasonError = await errorOf(seasonsService.delete(leagueA, references.seasonId, SYSTEM_CONTEXT));

      expect(categoryError).toMatchObject({ code: 'CATEGORY_IN_USE', status: 409 });
      expect(seasonError).toMatchObject({ code: 'SEASON_HAS_TOURNAMENTS', status: 409 });
    });
  });

  describe('service writes', () => {
    it('creates with the stored ids, increasing the revision of the season and the category once', async () => {
      const created = await service.create(
        leagueA,
        buildTournamentInput({
          seasonId: references.seasonId.toUpperCase(),
          categoryId: references.categoryId.toUpperCase(),
        }),
        SYSTEM_CONTEXT,
      );

      expect(created).toMatchObject(references);
      expect(await revisionOf(seasonModel, references.seasonId)).toBe(1);
      expect(await revisionOf(categoryModel, references.categoryId)).toBe(1);
    });

    it('keeps no revision increase when the create fails after the locks', async () => {
      const error = await errorOf(
        service.create(
          leagueA,
          buildTournamentInput(references, { startsOn: '2025-12-01', endsOn: '2026-01-01' }),
          SYSTEM_CONTEXT,
        ),
      );

      expect(error).toMatchObject({ code: 'TOURNAMENT_START_OUTSIDE_SEASON_YEAR' });
      expect(await revisionOf(seasonModel, references.seasonId)).toBe(0);
      expect(await revisionOf(categoryModel, references.categoryId)).toBe(0);
      expect(await tournamentModel.countDocuments().exec()).toBe(0);
    });

    it('locks only the new category on a category change', async () => {
      const created = await service.create(leagueA, buildTournamentInput(references), SYSTEM_CONTEXT);
      const other = await categoriesRepository.create({ ...buildCategoryInput(), leagueId: leagueA });

      const updated = await service.update(leagueA, created.id, { categoryId: other.id }, SYSTEM_CONTEXT);

      expect(updated.categoryId).toBe(other.id);
      expect(await revisionOf(categoryModel, other.id)).toBe(1);
      expect(await revisionOf(categoryModel, references.categoryId)).toBe(1);
      expect(await revisionOf(seasonModel, references.seasonId)).toBe(1);
    });
  });

  describe('lockActiveCategory', () => {
    it('increases revision inside the transaction and returns the category', async () => {
      const locked = await transactions.run((session) =>
        categoriesService.lockActiveCategory(leagueA, references.categoryId, session),
      );

      expect(locked.id).toBe(references.categoryId);
      expect(await revisionOf(categoryModel, references.categoryId)).toBe(1);
    });

    it('answers 409 CATEGORY_INACTIVE for an inactive category and 404 for one of another league', async () => {
      await categoriesRepository.update(leagueA, references.categoryId, { active: false });
      const ofB = await createReferences(LEAGUE_B);

      const inactive = await errorOf(
        transactions.run((session) => categoriesService.lockActiveCategory(leagueA, references.categoryId, session)),
      );
      const otherLeague = await errorOf(
        transactions.run((session) => categoriesService.lockActiveCategory(leagueA, ofB.categoryId, session)),
      );

      expect(inactive).toMatchObject({ code: 'CATEGORY_INACTIVE', status: 409 });
      expect(otherLeague).toMatchObject({ code: 'CATEGORY_NOT_FOUND', status: 404 });
      expect(await revisionOf(categoryModel, references.categoryId)).toBe(0);
      expect(await revisionOf(categoryModel, ofB.categoryId)).toBe(0);
    });
  });

  describe('lockOpenTournament', () => {
    it('increases revision inside the transaction without moving updatedAt', async () => {
      const created = await repository.create(buildData());

      const locked = await transactions.run((session) => service.lockOpenTournament(leagueA, created.id, session));

      expect(locked).toEqual(created);
      expect(await revisionOf(tournamentModel, created.id)).toBe(1);
    });

    it('answers 409 TOURNAMENT_CLOSED for a finished tournament and keeps the revision', async () => {
      const created = await repository.create(buildData());
      await repository.setStatus(leagueA, created.id, 'finished');

      const error = await errorOf(
        transactions.run((session) => service.lockOpenTournament(leagueA, created.id, session)),
      );

      expect(error).toMatchObject({ code: 'TOURNAMENT_CLOSED', status: 409 });
      expect(await revisionOf(tournamentModel, created.id)).toBe(0);
    });
  });

  describe('settings changes', () => {
    async function storedOf(id: string): Promise<Record<string, unknown> | null> {
      return tournamentModel.collection.findOne({ _id: new Types.ObjectId(id) });
    }

    it('stores the new values and one history item per changed setting with the same instant, without _id', async () => {
      const created = await repository.create(buildData());

      const updated = await service.changeSettings(
        leagueA,
        created.id,
        {
          changes: {
            minAppearances: 4,
            forfeitRuns: 9,
            rosterDeadline: { days: 1, time: '20:00' },
            gameTiebreak: { method: 'extraInnings', maxExtraInnings: 2 },
          },
          reason: REASON,
        },
        USER_CONTEXT,
      );

      const stored = await storedOf(created.id);
      expect(stored?.settings).toEqual({
        minAppearances: 4,
        oneCategoryPerSeason: false,
        rosterDeadline: { days: 1, time: '20:00' },
        transfersPerPlayer: 0,
        forfeitRuns: 9,
        forfeitCredit: true,
        gameTiebreak: { method: 'extraInnings', maxExtraInnings: 2 },
        standingsTiebreakers: [],
      });
      const history = stored?.changeHistory;
      if (!Array.isArray(history)) throw new Error('expected a stored history');
      const [first] = history as Record<string, unknown>[];
      expect(history).toEqual([
        {
          at: first?.at,
          actorId: new Types.ObjectId(ACTOR_ID),
          field: 'minAppearances',
          from: 5,
          to: 4,
          reason: REASON,
        },
        {
          at: first?.at,
          actorId: new Types.ObjectId(ACTOR_ID),
          field: 'rosterDeadline',
          from: { days: 2, time: '23:59' },
          to: { days: 1, time: '20:00' },
          reason: REASON,
        },
        {
          at: first?.at,
          actorId: new Types.ObjectId(ACTOR_ID),
          field: 'gameTiebreak',
          from: { method: 'extraInningsThenCoin' },
          to: { method: 'extraInnings', maxExtraInnings: 2 },
          reason: REASON,
        },
      ]);
      expect(first?.at).toBeInstanceOf(Date);
      expect(updated.changeHistory.map((change) => change.field)).toEqual([
        'minAppearances',
        'rosterDeadline',
        'gameTiebreak',
      ]);
      expect(updated.settings.minAppearances).toBe(4);
    });

    it('records the audit entry with the setting names and the reason code, never values or the free text', async () => {
      const created = await repository.create(buildData());

      await service.changeSettings(
        leagueA,
        created.id,
        { changes: { minAppearances: 4 }, reason: REASON },
        USER_CONTEXT,
      );

      const entries = await auditLogModel.find({ entityId: created.id }).lean<Record<string, unknown>[]>().exec();
      expect(entries).toHaveLength(1);
      expect(entries[0]).toMatchObject({
        action: 'tournament.settingsChanged',
        changedFields: ['minAppearances'],
        reason: 'settingsChange',
      });
      expect(JSON.stringify(entries[0])).not.toContain('Fake reason');
    });

    it('stores an audit entry whose only keys are the generic ones, so no value can travel in it', async () => {
      const created = await repository.create(buildData());

      await service.changeSettings(
        leagueA,
        created.id,
        { changes: { forfeitRuns: 7, rosterDeadline: { days: 1, time: '20:00' } }, reason: REASON },
        USER_CONTEXT,
      );

      const [entry] = await auditLogModel.find({ entityId: created.id }).lean<Record<string, unknown>[]>().exec();
      expect(Object.keys(entry ?? {}).sort()).toEqual(
        [
          '_id',
          'action',
          'actorId',
          'actorType',
          'at',
          'changedFields',
          'entityId',
          'entityType',
          'organizationId',
          'reason',
        ].sort(),
      );
      expect(entry?.changedFields).toEqual(['rosterDeadline', 'forfeitRuns']);
      expect(JSON.stringify(entry)).not.toContain('20:00');
    });

    it('removes innings with null without storing a null value', async () => {
      const created = await repository.create(buildData());
      await service.changeSettings(leagueA, created.id, { changes: { innings: 7 }, reason: REASON }, USER_CONTEXT);

      const removed = await service.changeSettings(
        leagueA,
        created.id,
        { changes: { innings: null }, reason: REASON },
        USER_CONTEXT,
      );

      const stored = await storedOf(created.id);
      expect(stored?.settings).not.toHaveProperty('innings');
      expect(removed.changeHistory.at(-1)).toMatchObject({ field: 'innings', from: 7, to: null });
    });

    it('sets an optional setting, then removes it with null ($unset), recording from and to', async () => {
      const created = await repository.create(buildData());

      await service.changeSettings(
        leagueA,
        created.id,
        { changes: { rainMinInnings: 6 }, reason: REASON },
        USER_CONTEXT,
      );
      const removed = await service.changeSettings(
        leagueA,
        created.id,
        { changes: { rainMinInnings: null }, reason: REASON },
        USER_CONTEXT,
      );

      const stored = await storedOf(created.id);
      expect(stored?.settings).not.toHaveProperty('rainMinInnings');
      expect(removed.settings).not.toHaveProperty('rainMinInnings');
      expect(removed.changeHistory.map(({ field, from, to }) => ({ field, from, to }))).toEqual([
        { field: 'rainMinInnings', from: null, to: 6 },
        { field: 'rainMinInnings', from: 6, to: null },
      ]);
    });

    it('removes the extra innings cap when the whole gameTiebreak comes without it', async () => {
      const created = await repository.create(buildData());
      await service.changeSettings(
        leagueA,
        created.id,
        { changes: { gameTiebreak: { method: 'extraInningsThenCoin', maxExtraInnings: 3 } }, reason: REASON },
        USER_CONTEXT,
      );

      const updated = await service.changeSettings(
        leagueA,
        created.id,
        { changes: { gameTiebreak: { method: 'extraInningsThenCoin' } }, reason: REASON },
        USER_CONTEXT,
      );

      expect((await storedOf(created.id))?.settings).toMatchObject({
        gameTiebreak: { method: 'extraInningsThenCoin' },
      });
      expect(updated.settings.gameTiebreak).toStrictEqual({ method: 'extraInningsThenCoin' });
      expect(updated.changeHistory.at(-1)).toMatchObject({
        from: { method: 'extraInningsThenCoin', maxExtraInnings: 3 },
        to: { method: 'extraInningsThenCoin' },
      });
    });

    it('rejects a value out of the limits in the repository with a Mongoose ValidationError', async () => {
      const created = await repository.create(buildData());

      const error = await errorOf(
        repository.applySettingsChanges(leagueA, created.id, [
          { at: new Date(), actorId: ACTOR_ID, field: 'forfeitRuns', from: 9, to: 12, reason: REASON },
        ]),
      );

      expect(error).toMatchObject({ name: 'ValidationError' });
      expect((await storedOf(created.id))?.changeHistory).toEqual([]);
    });

    it('does not change the settings of a tournament of another league', async () => {
      const ofB = await repository.create(buildData({}, LEAGUE_B, await createReferences(LEAGUE_B)));

      const error = await errorOf(
        service.changeSettings(leagueA, ofB.id, { changes: { minAppearances: 4 }, reason: REASON }, USER_CONTEXT),
      );

      expect(error).toMatchObject({ code: 'TOURNAMENT_NOT_FOUND' });
      expect(await repository.findById(LEAGUE_B, ofB.id)).toEqual(ofB);
    });
  });

  /**
   * Two real overlapping transactions. The first one runs until it has written the shared document
   * (a season or category, through a lock, a status change or a delete) and is held open there. The
   * second one writes the same document, gets a WriteConflict (TransientTransactionError) and
   * `TransactionRunner` retries it; on its second attempt the test releases the first, which commits.
   * The retries of the second then run against the committed state, so the outcome is deterministic.
   */
  describe('concurrent transactions', () => {
    interface Race {
      /** Resolves once the first transaction wrote the shared document; it stays open until `release`. */
      readonly firstWrote: Deferred;
      readonly releaseFirst: Deferred;
      /** Counts an attempt of the second transaction and releases the first on the second attempt. */
      attemptOfSecond(): void;
      attempts(): number;
    }

    function race(): Race {
      const firstWrote = deferred();
      const releaseFirst = deferred();
      let attempts = 0;
      return {
        firstWrote,
        releaseFirst,
        attemptOfSecond: () => {
          attempts += 1;
          if (attempts === 2) releaseFirst.resolve();
        },
        attempts: () => attempts,
      };
    }

    /** Holds the first transaction right after `TournamentsRepository.create` wrote the tournament. */
    function holdAfterTournamentCreate(current: Race): void {
      const original = repository.create.bind(repository);
      jest.spyOn(repository, 'create').mockImplementationOnce(async (data, session) => {
        const created = await original(data, session);
        current.firstWrote.resolve();
        await current.releaseFirst.promise;
        return created;
      });
    }

    /** Counts the attempts of a tournament create through its first lock, `lockOpenSeason`. */
    function countCreateAttempts(current: Race): void {
      const original = seasonsService.lockOpenSeason.bind(seasonsService);
      jest.spyOn(seasonsService, 'lockOpenSeason').mockImplementation((leagueId, seasonId, session) => {
        current.attemptOfSecond();
        return original(leagueId, seasonId, session);
      });
    }

    /** Runs `first`, then `second` once the first wrote; the first is released even if the second never retries. */
    async function runRace(
      current: Race,
      first: () => Promise<unknown>,
      second: () => Promise<unknown>,
    ): Promise<[PromiseSettledResult<unknown>, PromiseSettledResult<unknown>]> {
      const firstDone = first();
      await current.firstWrote.promise;
      const secondDone = second().finally(() => {
        current.releaseFirst.resolve();
      });
      const [firstResult, secondResult] = await Promise.allSettled([firstDone, secondDone]);
      return [firstResult, secondResult];
    }

    it('season delete vs tournament create (create first): the delete retries and answers SEASON_HAS_TOURNAMENTS', async () => {
      const current = race();
      holdAfterTournamentCreate(current);
      const originalBump = seasonsRepository.bumpRevision.bind(seasonsRepository);

      const [created, deleted] = await runRace(
        current,
        () => service.create(leagueA, buildTournamentInput(references), SYSTEM_CONTEXT),
        () => {
          jest.spyOn(seasonsRepository, 'bumpRevision').mockImplementation((leagueId, id, session) => {
            current.attemptOfSecond();
            return originalBump(leagueId, id, session);
          });
          return seasonsService.delete(leagueA, references.seasonId, SYSTEM_CONTEXT);
        },
      );

      expect(created.status).toBe('fulfilled');
      expect(deleted).toMatchObject({ status: 'rejected', reason: { code: 'SEASON_HAS_TOURNAMENTS' } });
      expect(current.attempts()).toBeGreaterThanOrEqual(2);
      expect(await seasonModel.countDocuments({ _id: references.seasonId }).exec()).toBe(1);
      expect(await tournamentModel.countDocuments().exec()).toBe(1);
    });

    it('season delete vs tournament create (delete first): the create retries and answers SEASON_NOT_FOUND', async () => {
      const current = race();
      const originalDelete = seasonsRepository.delete.bind(seasonsRepository);
      jest.spyOn(seasonsRepository, 'delete').mockImplementationOnce(async (leagueId, id, session) => {
        const deleted = await originalDelete(leagueId, id, session);
        current.firstWrote.resolve();
        await current.releaseFirst.promise;
        return deleted;
      });

      const [deleted, created] = await runRace(
        current,
        () => seasonsService.delete(leagueA, references.seasonId, SYSTEM_CONTEXT),
        () => {
          countCreateAttempts(current);
          return service.create(leagueA, buildTournamentInput(references), SYSTEM_CONTEXT);
        },
      );

      expect(deleted.status).toBe('fulfilled');
      expect(created).toMatchObject({ status: 'rejected', reason: { code: 'SEASON_NOT_FOUND' } });
      expect(current.attempts()).toBeGreaterThanOrEqual(2);
      expect(await tournamentModel.countDocuments().exec()).toBe(0);
    });

    it('category delete vs tournament create (create first): the delete retries and answers CATEGORY_IN_USE', async () => {
      const current = race();
      holdAfterTournamentCreate(current);
      const originalFind = categoriesRepository.findById.bind(categoriesRepository);

      const [created, deleted] = await runRace(
        current,
        () => service.create(leagueA, buildTournamentInput(references), SYSTEM_CONTEXT),
        () => {
          jest.spyOn(categoriesRepository, 'findById').mockImplementation((leagueId, id, session) => {
            current.attemptOfSecond();
            return originalFind(leagueId, id, session);
          });
          return categoriesService.delete(leagueA, references.categoryId, SYSTEM_CONTEXT);
        },
      );

      expect(created.status).toBe('fulfilled');
      expect(deleted).toMatchObject({ status: 'rejected', reason: { code: 'CATEGORY_IN_USE' } });
      expect(current.attempts()).toBeGreaterThanOrEqual(2);
      expect(await categoryModel.countDocuments({ _id: references.categoryId }).exec()).toBe(1);
    });

    it('category delete vs tournament create (delete first): the create retries and answers CATEGORY_NOT_FOUND', async () => {
      const current = race();
      const originalDelete = categoriesRepository.delete.bind(categoriesRepository);
      jest.spyOn(categoriesRepository, 'delete').mockImplementationOnce(async (leagueId, id, session) => {
        const deleted = await originalDelete(leagueId, id, session);
        current.firstWrote.resolve();
        await current.releaseFirst.promise;
        return deleted;
      });
      const originalLock = categoriesService.lockActiveCategory.bind(categoriesService);

      const [deleted, created] = await runRace(
        current,
        () => categoriesService.delete(leagueA, references.categoryId, SYSTEM_CONTEXT),
        () => {
          jest.spyOn(categoriesService, 'lockActiveCategory').mockImplementation((leagueId, id, session) => {
            current.attemptOfSecond();
            return originalLock(leagueId, id, session);
          });
          return service.create(leagueA, buildTournamentInput(references), SYSTEM_CONTEXT);
        },
      );

      expect(deleted.status).toBe('fulfilled');
      expect(created).toMatchObject({ status: 'rejected', reason: { code: 'CATEGORY_NOT_FOUND' } });
      expect(current.attempts()).toBeGreaterThanOrEqual(2);
      expect(await tournamentModel.countDocuments().exec()).toBe(0);
    });

    it('season close vs tournament create (close first): the create retries and answers SEASON_FINISHED', async () => {
      await seasonsRepository.setStatus(leagueA, references.seasonId, 'active');
      const current = race();
      const originalSetStatus = seasonsRepository.setStatus.bind(seasonsRepository);
      jest.spyOn(seasonsRepository, 'setStatus').mockImplementationOnce(async (leagueId, id, status, session) => {
        const updated = await originalSetStatus(leagueId, id, status, session);
        current.firstWrote.resolve();
        await current.releaseFirst.promise;
        return updated;
      });

      const [closed, created] = await runRace(
        current,
        () => seasonsService.changeStatus(leagueA, references.seasonId, 'finished', SYSTEM_CONTEXT),
        () => {
          countCreateAttempts(current);
          return service.create(leagueA, buildTournamentInput(references), SYSTEM_CONTEXT);
        },
      );

      expect(closed.status).toBe('fulfilled');
      expect(created).toMatchObject({ status: 'rejected', reason: { code: 'SEASON_FINISHED' } });
      expect(current.attempts()).toBeGreaterThanOrEqual(2);
      expect(await tournamentModel.countDocuments().exec()).toBe(0);
    });

    it('season close vs tournament create (create first): the close retries and the tournament predates it', async () => {
      await seasonsRepository.setStatus(leagueA, references.seasonId, 'active');
      const current = race();
      holdAfterTournamentCreate(current);
      const originalSetStatus = seasonsRepository.setStatus.bind(seasonsRepository);

      const [created, closed] = await runRace(
        current,
        () => service.create(leagueA, buildTournamentInput(references), SYSTEM_CONTEXT),
        () => {
          jest.spyOn(seasonsRepository, 'setStatus').mockImplementation((leagueId, id, status, session) => {
            current.attemptOfSecond();
            return originalSetStatus(leagueId, id, status, session);
          });
          return seasonsService.changeStatus(leagueA, references.seasonId, 'finished', SYSTEM_CONTEXT);
        },
      );

      expect(created.status).toBe('fulfilled');
      expect(closed.status).toBe('fulfilled');
      expect(current.attempts()).toBeGreaterThanOrEqual(2);
      // Created while the season was still open, then closed: a consistent history.
      expect(await tournamentModel.countDocuments({ seasonId: references.seasonId }).exec()).toBe(1);
      expect((await seasonsRepository.findById(leagueA, references.seasonId))?.status).toBe('finished');
    });
    it('settings change vs settings change: the second retries and records the value the first wrote as from', async () => {
      const created = await repository.create(buildData());
      const current = race();
      const originalApply = repository.applySettingsChanges.bind(repository);
      jest.spyOn(repository, 'applySettingsChanges').mockImplementationOnce(async (leagueId, id, changes, session) => {
        const updated = await originalApply(leagueId, id, changes, session);
        current.firstWrote.resolve();
        await current.releaseFirst.promise;
        return updated;
      });
      const originalFind = repository.findById.bind(repository);

      const [first, second] = await runRace(
        current,
        () =>
          service.changeSettings(
            leagueA,
            created.id,
            { changes: { minAppearances: 4 }, reason: 'Fake first' },
            USER_CONTEXT,
          ),
        () => {
          jest.spyOn(repository, 'findById').mockImplementation((leagueId, id, session) => {
            current.attemptOfSecond();
            return originalFind(leagueId, id, session);
          });
          return service.changeSettings(
            leagueA,
            created.id,
            { changes: { minAppearances: 3 }, reason: 'Fake second' },
            USER_CONTEXT,
          );
        },
      );

      expect(first.status).toBe('fulfilled');
      expect(second.status).toBe('fulfilled');
      expect(current.attempts()).toBeGreaterThanOrEqual(2);
      const stored = await originalFind(leagueA, created.id);
      expect(stored?.settings.minAppearances).toBe(3);
      expect(stored?.changeHistory.map(({ from, to, reason }) => ({ from, to, reason }))).toEqual([
        { from: 5, to: 4, reason: 'Fake first' },
        { from: 4, to: 3, reason: 'Fake second' },
      ]);
    });
  });
});
