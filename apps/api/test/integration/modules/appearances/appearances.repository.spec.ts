import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { AppearancesRepository } from '../../../../src/modules/appearances/appearances.repository';
import type { AppearanceData } from '../../../../src/modules/appearances/appearances.types';
import { Appearance, AppearanceSchema } from '../../../../src/modules/appearances/schemas/appearance.schema';

const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();

function buildAppearance(overrides: Partial<AppearanceData> = {}): AppearanceData {
  return {
    leagueId: LEAGUE_A,
    tournamentId: new Types.ObjectId().toHexString(),
    gameId: new Types.ObjectId().toHexString(),
    reportId: new Types.ObjectId().toHexString(),
    teamEntryId: new Types.ObjectId().toHexString(),
    rosterEntryId: new Types.ObjectId().toHexString(),
    playerId: new Types.ObjectId().toHexString(),
    number: 23,
    type: 'scoresheet',
    gameDate: '2027-03-07',
    ...overrides,
  };
}

describe('AppearancesRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let appearanceModel: Model<Appearance>;
  let repository: AppearancesRepository;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        AppConfigModule,
        DatabaseModule,
        MongooseModule.forFeature([{ name: Appearance.name, schema: AppearanceSchema }]),
      ],
      providers: [AppearancesRepository],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    appearanceModel = moduleRef.get<Model<Appearance>>(getModelToken(Appearance.name));
    repository = moduleRef.get(AppearancesRepository);
    await appearanceModel.syncIndexes();
  });

  beforeEach(async () => {
    await appearanceModel.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  it('stores every appearance of a game with its ids, number, type and league date', async () => {
    const first = buildAppearance();
    const second = buildAppearance({ gameId: first.gameId, number: 7 });

    await repository.insertMany([first, second]);

    const stored = await appearanceModel.find({ gameId: first.gameId }).sort({ number: -1 }).lean().exec();
    expect(JSON.parse(JSON.stringify(stored))).toEqual([
      expect.objectContaining({ ...first, _id: expect.any(String), createdAt: expect.any(String) }),
      expect.objectContaining({ ...second, _id: expect.any(String) }),
    ]);
    expect(stored[0]).not.toHaveProperty('updatedAt');
    expect(stored[0]).not.toHaveProperty('__v');
  });

  it('refuses a second appearance of a player in the same game of the league', async () => {
    const first = buildAppearance();

    await repository.insertMany([first]);

    await expect(repository.insertMany([{ ...first, reportId: new Types.ObjectId().toHexString() }])).rejects.toEqual(
      expect.any(DuplicateKeyError),
    );
    expect(await appearanceModel.countDocuments({ gameId: first.gameId })).toBe(1);
  });

  it('counts the same player once per game, so other games and leagues are apart', async () => {
    const first = buildAppearance();

    await repository.insertMany([
      first,
      { ...first, gameId: new Types.ObjectId().toHexString() },
      { ...first, leagueId: LEAGUE_B },
    ]);

    expect(await appearanceModel.countDocuments({ playerId: first.playerId })).toBe(3);
  });

  it('writes nothing for an empty list', async () => {
    await repository.insertMany([]);

    expect(await appearanceModel.countDocuments()).toBe(0);
  });

  it('deletes every appearance of a game of the league, leaving other games and leagues', async () => {
    const first = buildAppearance();
    const otherGame = buildAppearance({ playerId: first.playerId });
    const otherLeague = buildAppearance({ leagueId: LEAGUE_B, gameId: first.gameId });
    await repository.insertMany([first, buildAppearance({ gameId: first.gameId }), otherGame, otherLeague]);

    const deleted = await repository.deleteForGame(LEAGUE_A, first.gameId);

    expect(deleted).toBe(2);
    expect(await appearanceModel.countDocuments({ gameId: first.gameId, leagueId: LEAGUE_A })).toBe(0);
    expect(await appearanceModel.countDocuments()).toBe(2);
  });

  it('deletes nothing from a game without appearances', async () => {
    await repository.insertMany([buildAppearance()]);

    const deleted = await repository.deleteForGame(LEAGUE_A, new Types.ObjectId().toHexString());

    expect(deleted).toBe(0);
    expect(await appearanceModel.countDocuments()).toBe(1);
  });

  it('refuses a malformed league date', async () => {
    await expect(repository.insertMany([buildAppearance({ gameDate: '07/03/2027' })])).rejects.toThrow();
  });
});
