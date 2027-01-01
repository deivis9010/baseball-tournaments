import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import mongoose, { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { GameReportsRepository } from '../../../../src/modules/game-reports/game-reports.repository';
import type {
  GameReportDraftData,
  GameReportDraftOwner,
} from '../../../../src/modules/game-reports/game-reports.types';
import { GameReport, GameReportSchema } from '../../../../src/modules/game-reports/schemas/game-report.schema';

const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();
const TOURNAMENT = new Types.ObjectId().toHexString();
const HOME = new Types.ObjectId().toHexString();
const AWAY = new Types.ObjectId().toHexString();

function ownerOf(gameId: string, leagueId = LEAGUE_A): GameReportDraftOwner {
  return { leagueId, tournamentId: TOURNAMENT, gameId };
}

function buildData(overrides: Partial<GameReportDraftData> = {}): GameReportDraftData {
  return {
    result: { homeRuns: 5, awayRuns: 3, inningsPlayed: 7, type: 'regular' },
    participants: [
      {
        teamEntryId: HOME,
        rosterEntryId: new Types.ObjectId().toHexString(),
        playerId: new Types.ObjectId().toHexString(),
        number: 23,
        sheetNumber: '23/7',
      },
      {
        teamEntryId: AWAY,
        rosterEntryId: new Types.ObjectId().toHexString(),
        playerId: new Types.ObjectId().toHexString(),
        number: 0,
      },
    ],
    ...overrides,
  };
}

describe('GameReportsRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let reportModel: Model<GameReport>;
  let repository: GameReportsRepository;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        AppConfigModule,
        DatabaseModule,
        MongooseModule.forFeature([{ name: GameReport.name, schema: GameReportSchema }]),
      ],
      providers: [GameReportsRepository],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    reportModel = moduleRef.get<Model<GameReport>>(getModelToken(GameReport.name));
    repository = moduleRef.get(GameReportsRepository);
    await reportModel.syncIndexes();
  });

  beforeEach(async () => {
    await reportModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  /** Stores a submitted version of a game, as the review flow will. */
  async function storeVersion(gameId: string, version: number): Promise<void> {
    await reportModel.collection.insertOne({
      leagueId: new Types.ObjectId(LEAGUE_A),
      tournamentId: new Types.ObjectId(TOURNAMENT),
      gameId: new Types.ObjectId(gameId),
      version,
      source: 'manual',
      level: 'quick',
      status: 'submitted',
      result: { homeRuns: version, awayRuns: 0, inningsPlayed: 7, type: 'regular' },
      participants: [],
      revision: 1,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  }

  it('builds the partial unique indexes of the versions and of the draft', async () => {
    const indexes = await reportModel.collection.indexes();

    const versions = indexes.find((index) => index.name === 'leagueId_1_gameId_1_version_1');
    const draft = indexes.find((index) => index.name === 'leagueId_1_gameId_1');

    expect(versions).toMatchObject({ unique: true, partialFilterExpression: { version: { $exists: true } } });
    expect(draft).toMatchObject({ unique: true, partialFilterExpression: { status: 'draft' } });
  });

  it('stores a draft at revision 1 without a version, and reads it back as stored', async () => {
    const gameId = new Types.ObjectId().toHexString();
    const data = buildData({
      result: {
        homeRuns: 2,
        awayRuns: 2,
        inningsPlayed: 9,
        type: 'regular',
        tiebreak: { method: 'coinToss', winnerEntryId: AWAY },
      },
    });

    const created = await repository.createDraft(ownerOf(gameId), data);
    const found = await repository.findDraft(LEAGUE_A, gameId);

    expect(created).toMatchObject({ status: 'draft', revision: 1, source: 'manual', level: 'quick', gameId });
    expect(created.version).toBeUndefined();
    expect(found).toEqual(created);
    expect(found?.result).toEqual(data.result);
    expect(found?.participants).toEqual(data.participants);
    const stored = await reportModel.collection.findOne({ _id: new Types.ObjectId(created.id) });
    expect(stored).not.toHaveProperty('version');
    expect(stored).not.toHaveProperty('__v');
  });

  it('keeps one draft per game: a second one is a duplicate key', async () => {
    const gameId = new Types.ObjectId().toHexString();
    await repository.createDraft(ownerOf(gameId), buildData());

    await expect(repository.createDraft(ownerOf(gameId), buildData())).rejects.toBeInstanceOf(DuplicateKeyError);
  });

  it('lets the same game have a draft in another league and drafts of other games', async () => {
    const gameId = new Types.ObjectId().toHexString();
    await repository.createDraft(ownerOf(gameId), buildData());

    await repository.createDraft(ownerOf(gameId, LEAGUE_B), buildData());
    await repository.createDraft(ownerOf(new Types.ObjectId().toHexString()), buildData());

    expect(await reportModel.countDocuments()).toBe(3);
  });

  it('replaces the draft at its revision and moves to the next one', async () => {
    const gameId = new Types.ObjectId().toHexString();
    await repository.createDraft(ownerOf(gameId), buildData());
    const next = buildData({ result: { homeRuns: 1, awayRuns: 0, inningsPlayed: 5, type: 'regular' } });

    const updated = await repository.updateDraft(LEAGUE_A, gameId, 1, next);

    expect(updated).toMatchObject({ revision: 2, result: next.result, participants: next.participants });
  });

  it('writes nothing from a stale revision, or for another league', async () => {
    const gameId = new Types.ObjectId().toHexString();
    await repository.createDraft(ownerOf(gameId), buildData());
    await repository.updateDraft(LEAGUE_A, gameId, 1, buildData());

    const stale = await repository.updateDraft(LEAGUE_A, gameId, 1, buildData());
    const otherLeague = await repository.updateDraft(LEAGUE_B, gameId, 2, buildData());

    expect(stale).toBeNull();
    expect(otherLeague).toBeNull();
    expect((await repository.findDraft(LEAGUE_A, gameId))?.revision).toBe(2);
  });

  it('rejects runs outside 0–99 in the schema too', async () => {
    const gameId = new Types.ObjectId().toHexString();

    await expect(
      repository.createDraft(
        ownerOf(gameId),
        buildData({ result: { homeRuns: 100, awayRuns: 0, inningsPlayed: 7, type: 'regular' } }),
      ),
    ).rejects.toBeInstanceOf(mongoose.Error.ValidationError);
  });

  it('finds the highest version of a game, never the draft or another game’s', async () => {
    const gameId = new Types.ObjectId().toHexString();
    await storeVersion(gameId, 1);
    await storeVersion(gameId, 2);
    await storeVersion(new Types.ObjectId().toHexString(), 5);
    await repository.createDraft(ownerOf(gameId), buildData());

    const latest = await repository.findLatestVersion(LEAGUE_A, gameId);

    expect(latest).toMatchObject({ version: 2, status: 'submitted' });
    expect(await repository.findLatestVersion(LEAGUE_B, gameId)).toBeNull();
  });

  it('refuses two versions with the same number for a game', async () => {
    const gameId = new Types.ObjectId().toHexString();
    await storeVersion(gameId, 1);

    await expect(storeVersion(gameId, 1)).rejects.toThrow(/duplicate key/);
  });

  it('reads the draft and the latest version through their indexes', async () => {
    const gameId = new Types.ObjectId().toHexString();
    await repository.createDraft(ownerOf(gameId), buildData());

    const draftPlan: unknown = await reportModel
      .findOne({ leagueId: LEAGUE_A, gameId, status: 'draft' })
      .explain('queryPlanner');
    const versionPlan: unknown = await reportModel
      .findOne({ leagueId: LEAGUE_A, gameId, version: mongoose.trusted({ $exists: true }) })
      .sort({ version: -1 })
      .explain('queryPlanner');

    expect(JSON.stringify(winningPlanOf(draftPlan))).toContain('leagueId_1_gameId_1"');
    expect(JSON.stringify(winningPlanOf(versionPlan))).toContain('leagueId_1_gameId_1_version_1');
  });

  describe('submitDraft', () => {
    const SCORER = new Types.ObjectId().toHexString();
    const AT = new Date('2027-03-10T18:00:00.000Z');

    function submission(version: number) {
      return { version, submittedBy: SCORER, submittedAt: AT, winnerEntryId: HOME };
    }

    it('turns the draft into the version with who, when and the winner, and leaves no draft', async () => {
      const gameId = new Types.ObjectId().toHexString();
      const draft = await repository.createDraft(ownerOf(gameId), buildData());

      const submitted = await repository.submitDraft(LEAGUE_A, gameId, draft.revision, submission(1));

      expect(submitted).toMatchObject({
        id: draft.id,
        status: 'submitted',
        version: 1,
        submittedBy: SCORER,
        submittedAt: AT,
        revision: 2,
        result: { homeRuns: 5, awayRuns: 3, winnerEntryId: HOME },
        participants: draft.participants,
      });
      expect(await repository.findDraft(LEAGUE_A, gameId)).toBeNull();
      expect(await repository.findLatestVersion(LEAGUE_A, gameId)).toMatchObject({ id: draft.id, version: 1 });
    });

    it('lets a game have a new draft next to its submitted versions, numbered after them', async () => {
      const gameId = new Types.ObjectId().toHexString();
      await storeVersion(gameId, 1);
      await storeVersion(gameId, 2);
      const draft = await repository.createDraft(ownerOf(gameId), buildData());

      const submitted = await repository.submitDraft(LEAGUE_A, gameId, draft.revision, submission(3));

      expect(submitted?.version).toBe(3);
      expect(await reportModel.countDocuments({ gameId })).toBe(3);
    });

    it('writes nothing from a stale revision, for another league or without a draft', async () => {
      const gameId = new Types.ObjectId().toHexString();
      const draft = await repository.createDraft(ownerOf(gameId), buildData());

      const stale = await repository.submitDraft(LEAGUE_A, gameId, draft.revision + 1, submission(1));
      const otherLeague = await repository.submitDraft(LEAGUE_B, gameId, draft.revision, submission(1));
      const noDraft = await repository.submitDraft(LEAGUE_A, new Types.ObjectId().toHexString(), 1, submission(1));

      expect([stale, otherLeague, noDraft]).toEqual([null, null, null]);
      expect(await repository.findDraft(LEAGUE_A, gameId)).toMatchObject({ status: 'draft', revision: 1 });
    });

    it('refuses a version number the game already has', async () => {
      const gameId = new Types.ObjectId().toHexString();
      await storeVersion(gameId, 1);
      const draft = await repository.createDraft(ownerOf(gameId), buildData());

      await expect(repository.submitDraft(LEAGUE_A, gameId, draft.revision, submission(1))).rejects.toBeInstanceOf(
        DuplicateKeyError,
      );
      expect(await repository.findDraft(LEAGUE_A, gameId)).not.toBeNull();
    });
  });
  describe('review', () => {
    it('returns a submitted version with the comment at the next revision, only from its revision', async () => {
      const gameId = new Types.ObjectId().toHexString();
      await storeVersion(gameId, 1);

      const stale = await repository.returnVersion(LEAGUE_A, gameId, 1, 2, 'Fake comment');
      const returned = await repository.returnVersion(LEAGUE_A, gameId, 1, 1, '  Fake comment  ');
      const again = await repository.returnVersion(LEAGUE_A, gameId, 1, 2, 'Fake comment');

      expect(stale).toBeNull();
      expect(returned).toMatchObject({ status: 'returned', reviewComment: 'Fake comment', revision: 2 });
      expect(again).toBeNull();
    });

    it('approves a submitted version with who and when, and finds it as the approved one', async () => {
      const gameId = new Types.ObjectId().toHexString();
      await storeVersion(gameId, 1);
      const approvedBy = new Types.ObjectId().toHexString();
      const approvedAt = new Date('2027-03-10T18:00:00.000Z');

      const before = await repository.findApprovedVersion(LEAGUE_A, gameId);
      const approved = await repository.approveVersion(LEAGUE_A, gameId, 1, 1, { approvedBy, approvedAt });
      const found = await repository.findApprovedVersion(LEAGUE_A, gameId);
      const otherLeague = await repository.findApprovedVersion(LEAGUE_B, gameId);

      expect(before).toBeNull();
      expect(approved).toMatchObject({ status: 'approved', approvedBy, approvedAt, revision: 2 });
      expect(found).toMatchObject({ id: approved?.id, version: 1 });
      expect(otherLeague).toBeNull();
    });

    it('refuses a review comment longer than the limit', async () => {
      const gameId = new Types.ObjectId().toHexString();
      await storeVersion(gameId, 1);

      await expect(repository.returnVersion(LEAGUE_A, gameId, 1, 1, 'x'.repeat(501))).rejects.toBeInstanceOf(
        mongoose.Error.ValidationError,
      );
    });
  });

  describe('correction', () => {
    const BOARD = new Types.ObjectId().toHexString();
    const CORRECTED_AT = new Date('2027-03-12T18:00:00.000Z');

    function correction(version: number, overrides: { correctionReason?: string } = {}) {
      return {
        version,
        ...buildData({ result: { homeRuns: 6, awayRuns: 3, inningsPlayed: 7, type: 'regular', winnerEntryId: HOME } }),
        correctionReason: 'Fake reason: one more run',
        correctedBy: BOARD,
        correctedAt: CORRECTED_AT,
        ...overrides,
      };
    }

    /** Version 1 approved, as a publication leaves it. */
    async function storeApproved(gameId: string): Promise<void> {
      await storeVersion(gameId, 1);
      await repository.approveVersion(LEAGUE_A, gameId, 1, 1, { approvedBy: BOARD, approvedAt: CORRECTED_AT });
    }

    it('keeps version 1 as superseded and stores version 2 approved by the board, found as the approved one', async () => {
      const gameId = new Types.ObjectId().toHexString();
      await storeApproved(gameId);

      const superseded = await repository.supersedeVersion(LEAGUE_A, gameId, 1, 2);
      const created = await repository.createCorrection(ownerOf(gameId), correction(2));
      const approved = await repository.findApprovedVersion(LEAGUE_A, gameId);
      const latest = await repository.findLatestVersion(LEAGUE_A, gameId);

      expect(superseded).toMatchObject({ version: 1, status: 'superseded', revision: 3, approvedBy: BOARD });
      expect(created).toMatchObject({
        version: 2,
        status: 'approved',
        source: 'manual',
        level: 'quick',
        revision: 1,
        result: { homeRuns: 6, awayRuns: 3, winnerEntryId: HOME },
        correctionReason: 'Fake reason: one more run',
        submittedBy: BOARD,
        submittedAt: CORRECTED_AT,
        approvedBy: BOARD,
        approvedAt: CORRECTED_AT,
      });
      expect(created.participants).toHaveLength(2);
      expect(approved?.id).toBe(created.id);
      expect(latest?.id).toBe(created.id);
      expect(await reportModel.countDocuments({ gameId: new Types.ObjectId(gameId) })).toBe(2);
    });

    it('supersedes only an approved version at its revision and of its league', async () => {
      const gameId = new Types.ObjectId().toHexString();
      await storeVersion(gameId, 1);

      const submitted = await repository.supersedeVersion(LEAGUE_A, gameId, 1, 1);
      await repository.approveVersion(LEAGUE_A, gameId, 1, 1, { approvedBy: BOARD, approvedAt: CORRECTED_AT });
      const stale = await repository.supersedeVersion(LEAGUE_A, gameId, 1, 1);
      const otherLeague = await repository.supersedeVersion(LEAGUE_B, gameId, 1, 2);

      expect([submitted, stale, otherLeague]).toEqual([null, null, null]);
      expect(await repository.findApprovedVersion(LEAGUE_A, gameId)).toMatchObject({ version: 1 });
    });

    it('refuses a correction with a version number the game already has', async () => {
      const gameId = new Types.ObjectId().toHexString();
      await storeApproved(gameId);

      await expect(repository.createCorrection(ownerOf(gameId), correction(1))).rejects.toBeInstanceOf(
        DuplicateKeyError,
      );
    });

    it('refuses a reason longer than 300 characters in the schema too', async () => {
      const gameId = new Types.ObjectId().toHexString();

      await expect(
        repository.createCorrection(ownerOf(gameId), correction(1, { correctionReason: 'x'.repeat(301) })),
      ).rejects.toBeInstanceOf(mongoose.Error.ValidationError);
    });
  });
});

/** The `winningPlan` of an `explain('queryPlanner')`, searched in its nested objects. */
function winningPlanOf(plan: unknown): unknown {
  if (typeof plan !== 'object' || plan === null) return undefined;
  if ('winningPlan' in plan) return plan.winningPlan;
  for (const value of Object.values(plan)) {
    const found = winningPlanOf(value);
    if (found !== undefined) return found;
  }
  return undefined;
}
