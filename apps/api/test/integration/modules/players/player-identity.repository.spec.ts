import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals';
import { getConnectionToken, getModelToken } from '@nestjs/mongoose';
import { Test, type TestingModule } from '@nestjs/testing';
import { type Connection, type Model, Types } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { ClockModule } from '../../../../src/common/time/clock.module';
import { AppConfigModule } from '../../../../src/core/config/config.module';
import { DatabaseModule } from '../../../../src/core/database/database.module';
import { OrganizationsModule } from '../../../../src/core/organizations/organizations.module';
import { PlayerIdentityRepository } from '../../../../src/modules/players/identity/player-identity.repository';
import type { IdentityData, IdentityOwner } from '../../../../src/modules/players/identity/player-identity.types';
import { PlayerIdentity } from '../../../../src/modules/players/identity/schemas/player-identity.schema';
import { PlayersModule } from '../../../../src/modules/players/players.module';

/** Fake roles: the repository must not depend on the league's real roles. */
const FAKE_ROLES = { roles: ['roleA'], adminRoles: ['roleA'] };
const LEAGUE_A = new Types.ObjectId().toHexString();
const LEAGUE_B = new Types.ObjectId().toHexString();

function newOwner(leagueId = LEAGUE_A): IdentityOwner {
  return { leagueId, playerId: new Types.ObjectId().toHexString() };
}

/** Both values are opaque for the repository, so readable fakes are enough. */
function dataWith(curpHash: string): IdentityData {
  return {
    curpEncrypted: `fake-ciphertext-of-${curpHash}`,
    curpHash,
    noticeVersion: 'v1',
    noticeAcceptedAt: new Date('2026-01-15T12:00:00.000Z'),
  };
}

describe('PlayerIdentityRepository (integration)', () => {
  let moduleRef: TestingModule;
  let connection: Connection;
  let model: Model<PlayerIdentity>;
  let repository: PlayerIdentityRepository;

  async function create(owner: IdentityOwner, curpHash: string): Promise<void> {
    await connection.transaction((session) => repository.create(owner, dataWith(curpHash), session));
  }

  async function replace(owner: IdentityOwner, curpHash: string): Promise<void> {
    await connection.transaction((session) => repository.replace(owner, dataWith(curpHash), session));
  }

  async function duplicateFieldsOf(operation: Promise<void>): Promise<readonly string[]> {
    const error: unknown = await operation.catch((caught: unknown) => caught);
    if (!(error instanceof DuplicateKeyError)) throw new Error('expected a DuplicateKeyError');
    return error.fields;
  }

  beforeAll(async () => {
    moduleRef = await Test.createTestingModule({
      imports: [AppConfigModule, ClockModule, DatabaseModule, OrganizationsModule.forRoot(FAKE_ROLES), PlayersModule],
    }).compile();
    connection = moduleRef.get<Connection>(getConnectionToken());
    model = moduleRef.get<Model<PlayerIdentity>>(getModelToken(PlayerIdentity.name));
    repository = moduleRef.get(PlayerIdentityRepository);
    await model.syncIndexes();
  });

  beforeEach(async () => {
    await model.deleteMany({});
  });

  afterAll(async () => {
    await connection.dropDatabase();
    await moduleRef.close();
  });

  it('reads back what it stored, without the fingerprint', async () => {
    const owner = newOwner();
    await create(owner, 'hash-1');

    const found = await repository.findByPlayer(owner);

    expect(found).toStrictEqual({
      curpEncrypted: 'fake-ciphertext-of-hash-1',
      noticeVersion: 'v1',
      noticeAcceptedAt: new Date('2026-01-15T12:00:00.000Z'),
    });
  });

  it('does not find the identity of a player under another league', async () => {
    const owner = newOwner();
    await create(owner, 'hash-1');

    expect(await repository.findByPlayer({ ...owner, leagueId: LEAGUE_B })).toBeNull();
  });

  it('tells a second identity of a player apart from a repeated CURP', async () => {
    const owner = newOwner();
    await create(owner, 'hash-1');

    expect(await duplicateFieldsOf(create(owner, 'hash-2'))).toEqual(['playerId']);
    expect(await duplicateFieldsOf(create(newOwner(), 'hash-1'))).toEqual(['leagueId', 'curpHash']);
  });

  it('finds the player of a fingerprint only in its league, by exact match', async () => {
    const owner = newOwner();
    await create(owner, 'hash-1');
    await create(newOwner(LEAGUE_B), 'hash-2');

    expect(await repository.findPlayerIdByHash(LEAGUE_A, 'hash-1')).toBe(owner.playerId);
    expect(await repository.findPlayerIdByHash(LEAGUE_B, 'hash-1')).toBeNull();
    expect(await repository.findPlayerIdByHash(LEAGUE_A, 'hash-2')).toBeNull();
    expect(await repository.findPlayerIdByHash(LEAGUE_A, 'hash')).toBeNull();
  });

  it('accepts the same fingerprint in another league', async () => {
    await create(newOwner(), 'hash-1');
    await create(newOwner(LEAGUE_B), 'hash-1');

    expect(await model.countDocuments().exec()).toBe(2);
  });

  it('lets several identities without a fingerprint live in one league (partial index)', async () => {
    const withoutCurp = () => ({ leagueId: new Types.ObjectId(LEAGUE_A), playerId: new Types.ObjectId() });

    // Raw documents: today's schema requires a CURP, the index must not.
    await connection.collection('playerIdentities').insertMany([withoutCurp(), withoutCurp()]);

    expect(await model.countDocuments().exec()).toBe(2);
  });

  it('replaces the stored values', async () => {
    const owner = newOwner();
    await create(owner, 'hash-1');

    await replace(owner, 'hash-2');

    expect(await repository.findByPlayer(owner)).toMatchObject({ curpEncrypted: 'fake-ciphertext-of-hash-2' });
  });

  it('rejects replacing with a CURP already used, or for a player without an identity', async () => {
    const owner = newOwner();
    await create(owner, 'hash-1');
    await create(newOwner(), 'hash-2');

    expect(await duplicateFieldsOf(replace(owner, 'hash-2'))).toEqual(['leagueId', 'curpHash']);
    await expect(replace(newOwner(), 'hash-3')).rejects.toThrow();
  });
});
