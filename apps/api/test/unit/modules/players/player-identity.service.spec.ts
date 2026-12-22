import { CURP_NOTICE_VERSION } from '@baseball-tournaments/contracts/baseball';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { Clock } from '../../../../src/common/time/clock';
import type { AuditContext } from '../../../../src/core/audit-log/audit-actor';
import { AuditLogService } from '../../../../src/core/audit-log/audit-log.service';
import { FieldEncryptionService } from '../../../../src/core/crypto/field-encryption.service';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { LeagueContextService } from '../../../../src/modules/league/league-context.service';
import { PlayerIdentityRepository } from '../../../../src/modules/players/identity/player-identity.repository';
import { PlayerIdentityService } from '../../../../src/modules/players/identity/player-identity.service';
import type { IdentityRecord } from '../../../../src/modules/players/identity/player-identity.types';
import { PlayersRepository } from '../../../../src/modules/players/players.repository';
import { buildSyntheticCurp } from '../../../builders/curp.builder';
import { FAKE_CLOCK_START, FakeClock } from '../../../helpers/fake-clock';

const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const PLAYER_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const AAD = `player-identity:${LEAGUE_ID}:${PLAYER_ID}`;
const CONTEXT: AuditContext = { actor: { type: 'system' } };
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CURP = buildSyntheticCurp();
const INPUT = { curp: CURP, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true, replace: false };

/** The orchestration with fakes; the rules end to end are in `player-identity.e2e-spec.ts`. */
describe('PlayerIdentityService', () => {
  let repository: jest.Mocked<Pick<PlayerIdentityRepository, 'findByPlayer' | 'create' | 'replace'>>;
  let encryption: jest.Mocked<Pick<FieldEncryptionService, 'encrypt' | 'decrypt' | 'fingerprint'>>;
  let record: jest.Mock;
  let service: PlayerIdentityService;

  beforeEach(async () => {
    repository = {
      findByPlayer: jest.fn(() => Promise.resolve<IdentityRecord | null>(null)),
      create: jest.fn(() => Promise.resolve()),
      replace: jest.fn(() => Promise.resolve()),
    };
    encryption = {
      encrypt: jest.fn(() => 'fake-ciphertext'),
      decrypt: jest.fn(() => CURP),
      fingerprint: jest.fn(() => 'fake-hash'),
    };
    record = jest.fn(() => Promise.resolve());
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayerIdentityService,
        { provide: PlayerIdentityRepository, useValue: repository },
        { provide: PlayersRepository, useValue: { findById: () => Promise.resolve({ id: PLAYER_ID }) } },
        { provide: FieldEncryptionService, useValue: encryption },
        { provide: LeagueContextService, useValue: { assertLeagueExists: () => Promise.resolve() } },
        { provide: AuditLogService, useValue: { record } },
        { provide: TransactionRunner, useValue: transactions },
        { provide: Clock, useValue: new FakeClock() },
      ],
    }).compile();
    service = moduleRef.get(PlayerIdentityService);
  });

  it('binds the ciphertext to the league and player, and the fingerprint to the league', async () => {
    await service.set(LEAGUE_ID, PLAYER_ID, INPUT, CONTEXT);

    expect(encryption.encrypt).toHaveBeenCalledWith(CURP, AAD);
    expect(encryption.fingerprint).toHaveBeenCalledWith(`player.curp:${LEAGUE_ID}`, CURP);
    expect(repository.create).toHaveBeenCalledWith(
      { leagueId: LEAGUE_ID, playerId: PLAYER_ID },
      {
        curpEncrypted: 'fake-ciphertext',
        curpHash: 'fake-hash',
        noticeVersion: CURP_NOTICE_VERSION,
        noticeAcceptedAt: FAKE_CLOCK_START,
      },
      FAKE_SESSION,
    );
  });

  it('saves a first CURP as such even when the request says replace', async () => {
    await service.set(LEAGUE_ID, PLAYER_ID, { ...INPUT, replace: true }, CONTEXT);

    expect(repository.create).toHaveBeenCalledTimes(1);
    expect(repository.replace).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ action: 'playerIdentity.set' }), FAKE_SESSION);
  });

  it.each([
    [['playerId'], 'PLAYER_CURP_ALREADY_SET'],
    [['leagueId', 'curpHash'], 'PLAYER_CURP_TAKEN'],
  ])('turns a violation of the unique index %j into 409 %s', async (fields, code) => {
    repository.create.mockRejectedValue(new DuplicateKeyError(fields));

    await expect(service.set(LEAGUE_ID, PLAYER_ID, INPUT, CONTEXT)).rejects.toMatchObject({ code, status: 409 });
    expect(record).not.toHaveBeenCalled();
  });

  it('decrypts with the AAD of the player, only to mask', async () => {
    const noticeAcceptedAt = new Date('2025-12-01T00:00:00.000Z');
    repository.findByPlayer.mockResolvedValue({
      curpEncrypted: 'fake-ciphertext',
      noticeVersion: 'v0',
      noticeAcceptedAt,
    });

    const view = await service.find(LEAGUE_ID, PLAYER_ID);

    expect(encryption.decrypt).toHaveBeenCalledWith('fake-ciphertext', AAD);
    expect(view).toStrictEqual({
      curpMasked: `${'•'.repeat(14)}${CURP.slice(-4)}`,
      noticeVersion: 'v0',
      noticeAcceptedAt,
    });
  });
});
