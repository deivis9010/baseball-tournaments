import { CURP_NOTICE_VERSION } from '@baseball-tournaments/contracts/baseball';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import { auditContextFields } from '../../../../src/core/audit-log/audit-actor';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { Clock } from '../../../../src/common/time/clock';
import type { AuditContext } from '../../../../src/core/audit-log/audit-actor';
import { AuditLogService } from '../../../../src/core/audit-log/audit-log.service';
import { FieldEncryptionService } from '../../../../src/core/crypto/field-encryption.service';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import type { AuthenticatedUser } from '../../../../src/core/auth/authenticated-user';
import { LeagueContextService } from '../../../../src/modules/league/league-context.service';
import { TeamAccessService } from '../../../../src/modules/league/team-access.service';
import { PlayerIdentityRepository } from '../../../../src/modules/players/identity/player-identity.repository';
import { PlayerIdentityService } from '../../../../src/modules/players/identity/player-identity.service';
import type { IdentityRecord } from '../../../../src/modules/players/identity/player-identity.types';
import {
  PLAYER_ROSTER_ACCESS,
  type PlayerRosterAccess,
} from '../../../../src/modules/players/identity/player-roster-access';
import { PlayersRepository } from '../../../../src/modules/players/players.repository';
import { buildSyntheticCurp } from '../../../builders/curp.builder';
import { FAKE_CLOCK_START, FakeClock } from '../../../helpers/fake-clock';

const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const PLAYER_ID = '665f1c2e8a1b2c3d4e5f6a7b';
const AAD = `player-identity:${LEAGUE_ID}:${PLAYER_ID}`;
const CONTEXT: AuditContext = { actor: { type: 'system' } };
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CURP = buildSyntheticCurp();
const TEAM_ID = '665f1c2e8a1b2c3d4e5f6a7c';
const BOARD: AuthenticatedUser = {
  id: '665f1c2e8a1b2c3d4e5f6a71',
  platformRoles: [],
  memberships: [
    { organizationId: LEAGUE_ID, organizationName: 'Fake League', organizationSlug: 'fake-league', role: 'board' },
  ],
  mustChangePassword: false,
};
const MANAGER: AuthenticatedUser = {
  ...BOARD,
  memberships: [
    {
      organizationId: LEAGUE_ID,
      organizationName: 'Fake League',
      organizationSlug: 'fake-league',
      role: 'manager',
      scope: { type: 'team', id: TEAM_ID },
    },
  ],
};
const INPUT = { curp: CURP, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true, replace: false };

/** The orchestration with fakes; the rules end to end are in `player-identity.e2e-spec.ts`. */
describe('PlayerIdentityService', () => {
  let repository: jest.Mocked<
    Pick<PlayerIdentityRepository, 'findByPlayer' | 'findPlayerIdByHash' | 'create' | 'replace'>
  >;
  let encryption: jest.Mocked<Pick<FieldEncryptionService, 'encrypt' | 'decrypt' | 'fingerprint'>>;
  let record: jest.Mock;
  let leagueContext: jest.Mocked<Pick<LeagueContextService, 'assertLeagueExists' | 'findLeagueId'>>;
  let isActiveOnTeams: jest.MockedFunction<PlayerRosterAccess['isActiveOnTeams']>;
  let rosterAccess: PlayerRosterAccess;
  let service: PlayerIdentityService;

  beforeEach(async () => {
    repository = {
      findByPlayer: jest.fn(() => Promise.resolve<IdentityRecord | null>(null)),
      findPlayerIdByHash: jest.fn(() => Promise.resolve<string | null>(null)),
      create: jest.fn(() => Promise.resolve()),
      replace: jest.fn(() => Promise.resolve()),
    };
    encryption = {
      encrypt: jest.fn(() => 'fake-ciphertext'),
      decrypt: jest.fn(() => CURP),
      fingerprint: jest.fn(() => 'fake-hash'),
    };
    record = jest.fn(() => Promise.resolve());
    isActiveOnTeams = jest.fn(() => Promise.resolve(true));
    rosterAccess = { isActiveOnTeams };
    leagueContext = {
      assertLeagueExists: jest.fn(() => Promise.resolve()),
      findLeagueId: jest.fn(() => Promise.resolve<string | null>(LEAGUE_ID)),
    };
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => work(FAKE_SESSION),
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        PlayerIdentityService,
        { provide: PlayerIdentityRepository, useValue: repository },
        // The stored player, with its canonical (lowercase) ids whatever the case of the request.
        {
          provide: PlayersRepository,
          useValue: { findById: () => Promise.resolve({ id: PLAYER_ID, leagueId: LEAGUE_ID }) },
        },
        { provide: FieldEncryptionService, useValue: encryption },
        { provide: LeagueContextService, useValue: leagueContext },
        TeamAccessService,
        { provide: PLAYER_ROSTER_ACCESS, useValue: rosterAccess },
        { provide: AuditLogService, useValue: { record } },
        { provide: TransactionRunner, useValue: transactions },
        { provide: Clock, useValue: new FakeClock() },
      ],
    }).compile();
    service = moduleRef.get(PlayerIdentityService);
  });

  it('binds the ciphertext to the league and player, and the fingerprint to the league', async () => {
    await service.set(LEAGUE_ID, PLAYER_ID, INPUT, CONTEXT, BOARD);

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
    await service.set(LEAGUE_ID, PLAYER_ID, { ...INPUT, replace: true }, CONTEXT, BOARD);

    expect(repository.create).toHaveBeenCalledTimes(1);
    expect(repository.replace).not.toHaveBeenCalled();
    expect(record).toHaveBeenCalledWith(expect.objectContaining({ action: 'playerIdentity.set' }), FAKE_SESSION);
  });

  it.each([
    [['playerId'], 'PLAYER_CURP_ALREADY_SET'],
    [['leagueId', 'curpHash'], 'PLAYER_CURP_TAKEN'],
  ])('turns a violation of the unique index %j into 409 %s', async (fields, code) => {
    repository.create.mockRejectedValue(new DuplicateKeyError(fields));

    await expect(service.set(LEAGUE_ID, PLAYER_ID, INPUT, CONTEXT, BOARD)).rejects.toMatchObject({ code, status: 409 });
    expect(record).not.toHaveBeenCalled();
  });

  describe('a manager', () => {
    it('saves the first CURP of a player on one of its rosters, checked with its teams in the transaction', async () => {
      await service.set(LEAGUE_ID, PLAYER_ID, INPUT, CONTEXT, MANAGER);

      expect(isActiveOnTeams).toHaveBeenCalledWith(LEAGUE_ID, PLAYER_ID, [TEAM_ID], FAKE_SESSION);
      expect(repository.create).toHaveBeenCalledTimes(1);
    });

    it('answers 403 FORBIDDEN for a player who is not on its rosters, and saves nothing', async () => {
      isActiveOnTeams.mockResolvedValue(false);

      await expect(service.set(LEAGUE_ID, PLAYER_ID, INPUT, CONTEXT, MANAGER)).rejects.toMatchObject({
        code: 'FORBIDDEN',
        status: 403,
      });
      expect(repository.create).not.toHaveBeenCalled();
      expect(record).not.toHaveBeenCalled();
    });

    it('answers 403 FORBIDDEN to a correction (replace), whatever the roster', async () => {
      await expect(
        service.set(LEAGUE_ID, PLAYER_ID, { ...INPUT, replace: true }, CONTEXT, MANAGER),
      ).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(repository.replace).not.toHaveBeenCalled();
    });

    it('records its 409 PLAYER_CURP_TAKEN after the rollback, with the code and never the CURP', async () => {
      repository.create.mockRejectedValue(new DuplicateKeyError(['leagueId', 'curpHash']));

      await expect(service.set(LEAGUE_ID, PLAYER_ID, INPUT, CONTEXT, MANAGER)).rejects.toMatchObject({
        code: 'PLAYER_CURP_TAKEN',
        status: 409,
      });

      expect(record).toHaveBeenCalledTimes(1);
      expect(record).toHaveBeenCalledWith({
        action: 'playerIdentity.setRejected',
        ...auditContextFields(CONTEXT),
        organizationId: LEAGUE_ID,
        entityType: 'playerIdentity',
        entityId: PLAYER_ID,
        reason: 'playerCurpTaken',
      });
      expect(JSON.stringify(record.mock.calls)).not.toContain(CURP);
    });

    it('records no rejection for another conflict', async () => {
      repository.create.mockRejectedValue(new DuplicateKeyError(['playerId']));

      await expect(service.set(LEAGUE_ID, PLAYER_ID, INPUT, CONTEXT, MANAGER)).rejects.toMatchObject({
        code: 'PLAYER_CURP_ALREADY_SET',
      });
      expect(record).not.toHaveBeenCalled();
    });

    it('answers 409 PLAYER_CURP_ALREADY_SET when the player already has a CURP', async () => {
      repository.findByPlayer.mockResolvedValue({
        curpEncrypted: 'fake-ciphertext',
        noticeVersion: CURP_NOTICE_VERSION,
        noticeAcceptedAt: FAKE_CLOCK_START,
      });

      await expect(service.set(LEAGUE_ID, PLAYER_ID, INPUT, CONTEXT, MANAGER)).rejects.toMatchObject({
        code: 'PLAYER_CURP_ALREADY_SET',
      });
    });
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

  describe('reveal', () => {
    const STORED: IdentityRecord = {
      curpEncrypted: 'fake-ciphertext',
      noticeVersion: CURP_NOTICE_VERSION,
      noticeAcceptedAt: FAKE_CLOCK_START,
    };

    it('decrypts with the AAD of the player and records the reveal before answering, without the value', async () => {
      repository.findByPlayer.mockResolvedValue(STORED);

      const curp = await service.reveal(LEAGUE_ID, PLAYER_ID, CONTEXT);

      expect(curp).toBe(CURP);
      expect(encryption.decrypt).toHaveBeenCalledWith('fake-ciphertext', AAD);
      expect(record).toHaveBeenCalledWith({
        action: 'playerIdentity.revealed',
        actorType: 'system',
        organizationId: LEAGUE_ID,
        entityType: 'playerIdentity',
        entityId: PLAYER_ID,
      });
    });

    it('answers nothing when the audit entry fails', async () => {
      repository.findByPlayer.mockResolvedValue(STORED);
      record.mockImplementationOnce(() => Promise.reject(new Error('fake audit outage')));

      await expect(service.reveal(LEAGUE_ID, PLAYER_ID, CONTEXT)).rejects.toThrow('fake audit outage');
    });

    it('answers 404 PLAYER_CURP_NOT_SET for a player without a CURP, and records nothing', async () => {
      await expect(service.reveal(LEAGUE_ID, PLAYER_ID, CONTEXT)).rejects.toMatchObject({
        code: 'PLAYER_CURP_NOT_SET',
        status: 404,
      });
      expect(record).not.toHaveBeenCalled();
    });
  });

  describe('findPlayerByCurp', () => {
    it('looks the player up by the fingerprint of the normalized CURP, scoped to the league', async () => {
      repository.findPlayerIdByHash.mockResolvedValue(PLAYER_ID);

      const found = await service.findPlayerByCurp(LEAGUE_ID, ` ${CURP.toLowerCase()} `, CONTEXT);

      expect(found).toMatchObject({ id: PLAYER_ID });
      expect(encryption.fingerprint).toHaveBeenCalledWith(`player.curp:${LEAGUE_ID}`, CURP);
      expect(repository.findPlayerIdByHash).toHaveBeenCalledWith(LEAGUE_ID, 'fake-hash');
      expect(encryption.decrypt).not.toHaveBeenCalled();
      expect(record).toHaveBeenCalledWith({
        action: 'player.searchedByCurp',
        actorType: 'system',
        organizationId: LEAGUE_ID,
        entityType: 'player',
        entityId: PLAYER_ID,
        reason: 'found',
      });
    });

    it('records notFound, without an entity, and answers 404 PLAYER_NOT_FOUND', async () => {
      await expect(service.findPlayerByCurp(LEAGUE_ID, CURP, CONTEXT)).rejects.toMatchObject({
        code: 'PLAYER_NOT_FOUND',
        status: 404,
      });
      expect(record).toHaveBeenCalledWith({
        action: 'player.searchedByCurp',
        actorType: 'system',
        organizationId: LEAGUE_ID,
        entityType: 'player',
        reason: 'notFound',
      });
    });

    it('rejects a text that is not a CURP before any lookup, and records nothing', async () => {
      await expect(service.findPlayerByCurp(LEAGUE_ID, 'not-a-curp', CONTEXT)).rejects.toMatchObject({
        code: 'PLAYER_CURP_INVALID',
        status: 400,
      });
      expect(encryption.fingerprint).not.toHaveBeenCalled();
      expect(repository.findPlayerIdByHash).not.toHaveBeenCalled();
      expect(record).not.toHaveBeenCalled();
    });

    it('answers nothing when the audit entry fails', async () => {
      repository.findPlayerIdByHash.mockResolvedValue(PLAYER_ID);
      record.mockImplementationOnce(() => Promise.reject(new Error('fake audit outage')));

      await expect(service.findPlayerByCurp(LEAGUE_ID, CURP, CONTEXT)).rejects.toThrow('fake audit outage');
    });
  });

  describe('canonical ids', () => {
    const UPPER_LEAGUE = LEAGUE_ID.toUpperCase();
    const UPPER_PLAYER = PLAYER_ID.toUpperCase();
    const STORED: IdentityRecord = {
      curpEncrypted: 'fake-ciphertext',
      noticeVersion: CURP_NOTICE_VERSION,
      noticeAcceptedAt: FAKE_CLOCK_START,
    };

    it('binds the AAD, the fingerprint and the audit entry to the stored ids, whatever the case of the request', async () => {
      await service.set(UPPER_LEAGUE, UPPER_PLAYER, INPUT, CONTEXT, BOARD);

      expect(encryption.encrypt).toHaveBeenCalledWith(CURP, AAD);
      expect(encryption.fingerprint).toHaveBeenCalledWith(`player.curp:${LEAGUE_ID}`, CURP);
      expect(repository.create).toHaveBeenCalledWith(
        { leagueId: LEAGUE_ID, playerId: PLAYER_ID },
        expect.anything(),
        FAKE_SESSION,
      );
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({ organizationId: LEAGUE_ID, entityId: PLAYER_ID }),
        FAKE_SESSION,
      );
    });

    it('decrypts with the canonical AAD when reading or revealing through an uppercase id', async () => {
      repository.findByPlayer.mockResolvedValue(STORED);

      await service.find(UPPER_LEAGUE, UPPER_PLAYER);
      await service.reveal(UPPER_LEAGUE, UPPER_PLAYER, CONTEXT);

      expect(encryption.decrypt.mock.calls).toEqual([
        ['fake-ciphertext', AAD],
        ['fake-ciphertext', AAD],
      ]);
      expect(record).toHaveBeenCalledWith(expect.objectContaining({ organizationId: LEAGUE_ID, entityId: PLAYER_ID }));
    });

    it('searches with the fingerprint of the canonical league id', async () => {
      await service.findPlayerByCurp(UPPER_LEAGUE, CURP, CONTEXT).catch(() => undefined);

      expect(encryption.fingerprint).toHaveBeenCalledWith(`player.curp:${LEAGUE_ID}`, CURP);
      expect(repository.findPlayerIdByHash).toHaveBeenCalledWith(LEAGUE_ID, 'fake-hash');
    });

    it('answers PLAYER_NOT_FOUND, with no lookup and no entry, under an organization that does not exist', async () => {
      leagueContext.findLeagueId.mockResolvedValueOnce(null);

      await expect(service.findPlayerByCurp(LEAGUE_ID, CURP, CONTEXT)).rejects.toMatchObject({
        code: 'PLAYER_NOT_FOUND',
        status: 404,
      });
      expect(repository.findPlayerIdByHash).not.toHaveBeenCalled();
      expect(record).not.toHaveBeenCalled();
    });
  });
});
