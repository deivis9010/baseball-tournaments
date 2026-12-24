import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { isRosterPlayerHidden, ROSTER_ENTRY_STATUSES } from '@baseball-tournaments/contracts/baseball';
import { getConnectionToken, getModelToken, MongooseModule } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { NAMED_TO_MANAGERS, RostersRepository } from '../../../../src/modules/rosters/rosters.repository';
import type { CreateRosterEntryData } from '../../../../src/modules/rosters/rosters.types';
import { RosterEntry, RosterEntrySchema } from '../../../../src/modules/rosters/schemas/roster-entry.schema';

const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();
const TOURNAMENT = new Types.ObjectId().toHexString();
const OTHER_TOURNAMENT = new Types.ObjectId().toHexString();
const TEAM_ENTRY = new Types.ObjectId().toHexString();
const TEAM = new Types.ObjectId().toHexString();
const AT = new Date('2026-03-01T12:00:00.000Z');

function buildData(overrides: Partial<CreateRosterEntryData> = {}): CreateRosterEntryData {
  return {
    leagueId: LEAGUE_A,
    seasonId: new Types.ObjectId().toHexString(),
    tournamentId: TOURNAMENT,
    teamEntryId: TEAM_ENTRY,
    teamId: TEAM,
    playerId: new Types.ObjectId().toHexString(),
    number: 7,
    positions: ['pitcher'],
    linkedByCurp: false,
    proposedAt: AT,
    proposedBy: new Types.ObjectId().toHexString(),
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

describe('RostersRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let model: Model<RosterEntry>;
  let repository: RostersRepository;

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [
        AppConfigModule,
        DatabaseModule,
        MongooseModule.forFeature([{ name: RosterEntry.name, schema: RosterEntrySchema }]),
      ],
      providers: [RostersRepository],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    model = moduleRef.get<Model<RosterEntry>>(getModelToken(RosterEntry.name));
    repository = moduleRef.get(RostersRepository);
    await model.syncIndexes();
  });

  beforeEach(async () => {
    await model.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  async function setStatus(id: string, status: string, active: boolean): Promise<void> {
    await model.updateOne({ _id: id }, { $set: { status, active } }).exec();
  }

  describe('indexes', () => {
    it('builds the unique partial indexes and the read indexes, each led by leagueId', async () => {
      const indexes = await model.collection.indexes();

      expect(indexes.find((index) => index.name === 'leagueId_1_tournamentId_1_playerId_1')).toMatchObject({
        unique: true,
        partialFilterExpression: { active: true },
      });
      expect(indexes.find((index) => index.name === 'leagueId_1_teamEntryId_1_number_1')).toMatchObject({
        unique: true,
        partialFilterExpression: { status: 'approved' },
      });
      expect(indexes.map(({ name }) => name)).toEqual(
        expect.arrayContaining(['leagueId_1_teamEntryId_1_number_1__id_1', 'leagueId_1_playerId_1_tournamentId_1']),
      );
    });

    it('rejects a second active entry of a player in a tournament, with the index fields', async () => {
      const data = buildData();
      await repository.createProposed(data);

      const error = await errorOf(
        repository.createProposed({ ...data, teamEntryId: new Types.ObjectId().toHexString() }),
      );

      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect(error).toMatchObject({ fields: ['leagueId', 'tournamentId', 'playerId'] });
    });

    it('accepts a new active entry once the old one is inactive, and the player in another tournament', async () => {
      const data = buildData();
      const first = await repository.createProposed(data);
      await repository.createProposed({ ...data, tournamentId: OTHER_TOURNAMENT });
      await setStatus(first.id, 'released', false);

      const again = await repository.createProposed(data);

      expect(again.active).toBe(true);
    });

    it('lets two proposals share a number but not two approved entries', async () => {
      const first = await repository.createProposed(buildData());
      const second = await repository.createProposed(buildData());
      await setStatus(first.id, 'approved', true);

      const error = await errorOf(model.updateOne({ _id: second.id }, { $set: { status: 'approved' } }).exec());

      expect(error).toMatchObject({ code: 11000 });
    });
  });

  describe('create', () => {
    it('stores a proposed, active entry at revision 1, without a decision', async () => {
      const created = await repository.createProposed(buildData());

      expect(created).toMatchObject({ status: 'proposed', active: true, positions: ['pitcher'], revision: 1 });
      expect(Object.keys(created)).not.toEqual(expect.arrayContaining(['resolvedAt']));
      expect(Object.keys(created)).not.toContain('_id');
    });

    it.each([
      ['a number above 99', { number: 100 }],
      ['a number with decimals', { number: 1.5 }],
    ])('rejects %s', async (_case, overrides) => {
      expect(await errorOf(repository.createProposed(buildData(overrides)))).toMatchObject({ name: 'ValidationError' });
    });

    it('rejects a repeated position', async () => {
      const error = await errorOf(repository.createProposed(buildData({ positions: ['pitcher', 'pitcher'] })));

      expect(error).toMatchObject({ name: 'ValidationError' });
    });
  });

  describe('changeStatus', () => {
    const BOARD_ID = new Types.ObjectId().toHexString();
    const APPROVAL = { status: 'approved', resolvedAt: AT, resolvedBy: BOARD_ID, from: '2026-03-01' } as const;
    const RELEASE = {
      status: 'released',
      releasedAt: AT,
      releasedBy: BOARD_ID,
      to: '2026-03-02',
      reason: 'Fake reason',
    } as const;

    it('approves a proposed entry at its revision: active, resolved and one revision more', async () => {
      const created = await repository.createProposed(buildData());

      const approved = await repository.changeStatus(LEAGUE_A, created.id, 1, {
        status: 'approved',
        resolvedAt: AT,
        resolvedBy: BOARD_ID,
        from: '2026-03-01',
        curpExceptionReason: 'Fake reason',
      });

      expect(approved).toMatchObject({
        status: 'approved',
        active: true,
        revision: 2,
        resolvedAt: AT,
        resolvedBy: BOARD_ID,
        from: '2026-03-01',
        curpExceptionReason: 'Fake reason',
      });
    });

    it('rejects with the reason and frees the player: no longer active', async () => {
      const created = await repository.createProposed(buildData());

      const rejected = await repository.changeStatus(LEAGUE_A, created.id, 1, {
        status: 'rejected',
        resolvedAt: AT,
        resolvedBy: BOARD_ID,
        reason: 'Fake reason',
      });
      const again = await repository.createProposed(buildData({ playerId: created.playerId }));

      expect(rejected).toMatchObject({ status: 'rejected', active: false, reason: 'Fake reason' });
      expect(again.active).toBe(true);
    });

    it.each([
      ['another revision', 2, LEAGUE_A],
      ['another league', 1, LEAGUE_B],
    ])('writes nothing for %s', async (_case, revision, leagueId) => {
      const created = await repository.createProposed(buildData());

      const result = await repository.changeStatus(leagueId, created.id, revision, {
        ...APPROVAL,
      });

      expect(result).toBeNull();
      expect(await model.countDocuments({ status: 'proposed' })).toBe(1);
    });

    it('writes nothing on an entry that is no longer proposed', async () => {
      const created = await repository.createProposed(buildData());
      await setStatus(created.id, 'rejected', false);

      expect(await repository.changeStatus(LEAGUE_A, created.id, 1, APPROVAL)).toBeNull();
    });

    it('refuses a second approved number in the team entry with a DuplicateKeyError, and tells it apart', async () => {
      const first = await repository.createProposed(buildData({ number: 9 }));
      const second = await repository.createProposed(buildData({ number: 9 }));
      await repository.changeStatus(LEAGUE_A, first.id, 1, APPROVAL);

      const taken = await repository.hasApprovedNumber(LEAGUE_A, TEAM_ENTRY, 9, second.id);
      const self = await repository.hasApprovedNumber(LEAGUE_A, TEAM_ENTRY, 9, first.id);
      const error = await errorOf(repository.changeStatus(LEAGUE_A, second.id, 1, APPROVAL));

      expect([taken, self]).toEqual([true, false]);
      expect(error).toBeInstanceOf(DuplicateKeyError);
      expect((error as DuplicateKeyError).fields).toEqual(['leagueId', 'teamEntryId', 'number']);
    });

    it('releases an approved entry: inactive, with the reason, the date and who; the number is free again', async () => {
      const created = await repository.createProposed(buildData({ number: 21 }));
      await repository.changeStatus(LEAGUE_A, created.id, 1, APPROVAL);

      const released = await repository.changeStatus(LEAGUE_A, created.id, 2, RELEASE);
      const again = await repository.createProposed(buildData({ playerId: created.playerId, number: 21 }));
      const approvedAgain = await repository.changeStatus(LEAGUE_A, again.id, 1, APPROVAL);

      expect(released).toMatchObject({
        status: 'released',
        active: false,
        revision: 3,
        from: '2026-03-01',
        to: '2026-03-02',
        reason: 'Fake reason',
        releasedAt: AT,
        releasedBy: BOARD_ID,
      });
      expect(approvedAgain).toMatchObject({ status: 'approved', number: 21 });
    });

    it.each(['proposed', 'rejected', 'released'] as const)('does not release a %s entry', async (status) => {
      const created = await repository.createProposed(buildData());
      if (status !== 'proposed') await setStatus(created.id, status, false);

      expect(await repository.changeStatus(LEAGUE_A, created.id, 1, RELEASE)).toBeNull();
    });

    it('refuses a date that is not YYYY-MM-DD', async () => {
      const created = await repository.createProposed(buildData());

      const error = await errorOf(
        repository.changeStatus(LEAGUE_A, created.id, 1, { ...APPROVAL, from: '01/03/2026' }),
      );

      expect(error).toMatchObject({ name: 'ValidationError' });
    });

    it('finds an entry only in its team entry and league', async () => {
      const created = await repository.createProposed(buildData());

      expect(await repository.findInTeamEntry(LEAGUE_A, TEAM_ENTRY, created.id)).toMatchObject({ id: created.id });
      expect(await repository.findInTeamEntry(LEAGUE_A, new Types.ObjectId().toHexString(), created.id)).toBeNull();
      expect(await repository.findInTeamEntry(LEAGUE_B, TEAM_ENTRY, created.id)).toBeNull();
    });
  });

  describe('reads', () => {
    it('lists the roster of one team entry of one league by number', async () => {
      const ten = await repository.createProposed(buildData({ number: 10 }));
      const two = await repository.createProposed(buildData({ number: 2 }));
      await repository.createProposed(buildData({ teamEntryId: new Types.ObjectId().toHexString() }));
      await repository.createProposed(buildData({ leagueId: LEAGUE_B }));

      const page = await repository.findPage(LEAGUE_A, TEAM_ENTRY, { page: 1, limit: 20 });

      expect(page.total).toBe(2);
      expect(page.items.map(({ id }) => id)).toEqual([two.id, ten.id]);
    });

    it('finds every entry of a player in the league only', async () => {
      const data = buildData();
      await repository.createProposed(data);
      await repository.createProposed({ ...data, leagueId: LEAGUE_B });

      expect(await repository.findByPlayer(LEAGUE_A, data.playerId)).toHaveLength(1);
    });

    it('tells whether an active entry of the team has a number', async () => {
      const created = await repository.createProposed(buildData({ number: 12 }));

      expect(await repository.hasActiveNumber(LEAGUE_A, TEAM_ENTRY, 12)).toBe(true);
      expect(await repository.hasActiveNumber(LEAGUE_A, TEAM_ENTRY, 13)).toBe(false);
      expect(await repository.hasActiveNumber(LEAGUE_B, TEAM_ENTRY, 12)).toBe(false);
      await setStatus(created.id, 'rejected', false);
      expect(await repository.hasActiveNumber(LEAGUE_A, TEAM_ENTRY, 12)).toBe(false);
    });

    it('tells whether a player is active on one of some teams', async () => {
      const data = buildData();
      await repository.createProposed(data);

      expect(await repository.isActiveOnTeams(LEAGUE_A, data.playerId, [TEAM])).toBe(true);
      expect(await repository.isActiveOnTeams(LEAGUE_A, data.playerId, [new Types.ObjectId().toHexString()])).toBe(
        false,
      );
      expect(await repository.isActiveOnTeams(LEAGUE_A, data.playerId, [])).toBe(false);
      expect(await repository.isActiveOnTeams(LEAGUE_B, data.playerId, [TEAM])).toBe(false);
    });

    it('does not count an entry linked by CURP until it is approved', async () => {
      const data = buildData({ linkedByCurp: true });
      const created = await repository.createProposed(data);

      const proposed = await repository.isActiveOnTeams(LEAGUE_A, data.playerId, [TEAM]);
      await setStatus(created.id, 'approved', true);
      const approved = await repository.isActiveOnTeams(LEAGUE_A, data.playerId, [TEAM]);

      expect([proposed, approved]).toEqual([false, true]);
    });

    it('names to managers in the query exactly the entries the shared rule does not hide', async () => {
      const cases = Object.values(ROSTER_ENTRY_STATUSES).flatMap((status) =>
        [true, false].map((linkedByCurp) => ({ status, linkedByCurp })),
      );
      const ids = new Map<string, (typeof cases)[number]>();
      for (const [number, item] of cases.entries()) {
        const created = await repository.createProposed(buildData({ linkedByCurp: item.linkedByCurp, number }));
        await model.updateOne({ _id: created.id }, { $set: { status: item.status } }).exec();
        ids.set(created.id, item);
      }

      const named = await model
        .find({ leagueId: LEAGUE_A, ...NAMED_TO_MANAGERS }, { _id: 1 })
        .lean()
        .exec();

      const expected = [...ids].filter(([, item]) => !isRosterPlayerHidden(item)).map(([id]) => id);
      expect(named.map(({ _id }) => String(_id)).sort()).toEqual(expected.sort());
      expect(expected.length).toBeGreaterThan(0);
      expect(expected.length).toBeLessThan(cases.length);
    });
  });
});
