import { DEFAULT_TOURNAMENT_SETTINGS, TOURNAMENT_STATUSES } from '@baseball-tournaments/contracts/baseball';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { HttpStatus } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import type { ClientSession } from 'mongoose';
import { DuplicateKeyError } from '../../../../src/common/database/duplicate-key-error';
import { AppError } from '../../../../src/common/errors/app-error';
import { Clock } from '../../../../src/common/time/clock';
import type { AuditContext } from '../../../../src/core/audit-log/audit-actor';
import { AuditLogService } from '../../../../src/core/audit-log/audit-log.service';
import type { AuthenticatedUser } from '../../../../src/core/auth/authenticated-user';
import { TransactionRunner } from '../../../../src/core/database/transaction-runner';
import { BASEBALL_ERRORS } from '../../../../src/modules/league/baseball-errors';
import { LeagueContextService } from '../../../../src/modules/league/league-context.service';
import { TeamAccessService } from '../../../../src/modules/league/team-access.service';
import { PlayerIdentityService } from '../../../../src/modules/players/identity/player-identity.service';
import { PlayersService } from '../../../../src/modules/players/players.service';
import type { PlayerRecord } from '../../../../src/modules/players/players.types';
import { RostersRepository } from '../../../../src/modules/rosters/rosters.repository';
import { RostersService } from '../../../../src/modules/rosters/rosters.service';
import type {
  CreateRosterEntryData,
  ChangeRosterEntryStatusInput,
  ProposeRosterEntryInput,
  RosterEntryRecord,
  RosterStatusChangeData,
} from '../../../../src/modules/rosters/rosters.types';
import { TeamEntriesService } from '../../../../src/modules/team-entries/team-entries.service';
import type { TeamEntryRecord } from '../../../../src/modules/team-entries/team-entries.types';
import { TeamsService } from '../../../../src/modules/teams/teams.service';
import type { TeamRecord } from '../../../../src/modules/teams/teams.types';
import { TournamentsService } from '../../../../src/modules/tournaments/tournaments.service';
import type { TournamentRecord } from '../../../../src/modules/tournaments/tournaments.types';
import { FAKE_CLOCK_START, FakeClock } from '../../../helpers/fake-clock';

const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const ACTOR_ID = '665f1c2e8a1b2c3d4e5f6a71';
const TOURNAMENT_ID = '665f1c2e8a1b2c3d4e5f6a72';
const TEAM_ID = '665f1c2e8a1b2c3d4e5f6a73';
const OTHER_TEAM_ID = '665f1c2e8a1b2c3d4e5f6a74';
const TEAM_ENTRY_ID = '665f1c2e8a1b2c3d4e5f6a75';
const OTHER_TEAM_ENTRY_ID = '665f1c2e8a1b2c3d4e5f6a7a';
const SEASON_ID = '665f1c2e8a1b2c3d4e5f6a76';
const PLAYER_ID = '665f1c2e8a1b2c3d4e5f6a77';
const ROSTER_ENTRY_ID = '665f1c2e8a1b2c3d4e5f6a78';
const FAKE_CURP = 'XXXX000101HYNXXX0FAKE';
const FAKE_SESSION = Object.freeze({}) as unknown as ClientSession;
const CONTEXT: AuditContext = { actor: { type: 'user', id: ACTOR_ID }, requestId: 'fake-request-1' };

function userWith(role: string, scopeTeamId?: string): AuthenticatedUser {
  return {
    id: ACTOR_ID,
    platformRoles: [],
    memberships: [
      {
        organizationId: LEAGUE_ID,
        organizationName: 'Fake League',
        organizationSlug: 'fake-league',
        role,
        ...(scopeTeamId === undefined ? {} : { scope: { type: 'team', id: scopeTeamId } }),
      },
    ],
    mustChangePassword: false,
  };
}

const BOARD = userWith('board');
const MANAGER = userWith('manager', TEAM_ID);
const OTHER_MANAGER = userWith('manager', OTHER_TEAM_ID);
const SCORER = userWith('scorer');

const EXISTING: ProposeRosterEntryInput = {
  player: { kind: 'existing', playerId: PLAYER_ID },
  number: 7,
  positions: ['pitcher'],
};
const NEW_WITH_CURP: ProposeRosterEntryInput = {
  player: {
    kind: 'new',
    player: {
      firstName: 'Jugador',
      lastName: 'Prueba',
      curp: { value: FAKE_CURP, noticeVersion: 'v1', noticeAccepted: true },
    },
  },
  number: 7,
  positions: [],
};
const NEW_WITHOUT_CURP: ProposeRosterEntryInput = {
  player: { kind: 'new', player: { firstName: 'Jugador', lastName: 'Prueba' } },
  number: 7,
  positions: [],
};

function buildTournament(): TournamentRecord {
  return {
    id: TOURNAMENT_ID,
    leagueId: LEAGUE_ID,
    seasonId: SEASON_ID,
    categoryId: '665f1c2e8a1b2c3d4e5f6a79',
    name: 'Fake Tournament',
    slug: 'fake-tournament',
    sport: 'baseball',
    status: TOURNAMENT_STATUSES.ACTIVE,
    startsOn: '2026-03-01',
    endsOn: '2026-07-31',
    settings: DEFAULT_TOURNAMENT_SETTINGS,
    changeHistory: [],
    createdAt: FAKE_CLOCK_START,
    updatedAt: FAKE_CLOCK_START,
  };
}

function buildTeamEntry(): TeamEntryRecord {
  return {
    id: TEAM_ENTRY_ID,
    leagueId: LEAGUE_ID,
    tournamentId: TOURNAMENT_ID,
    teamId: TEAM_ID,
    joinedOn: '2026-01-15',
    status: 'active',
    createdAt: FAKE_CLOCK_START,
    updatedAt: FAKE_CLOCK_START,
  };
}

function buildTeam(id: string): TeamRecord {
  return {
    id,
    leagueId: LEAGUE_ID,
    name: id === TEAM_ID ? 'Fake Team' : 'Other Fake Team',
    slug: id === TEAM_ID ? 'fake-team' : 'other-fake-team',
    colors: { primary: '#112233' },
    active: true,
    createdAt: FAKE_CLOCK_START,
    updatedAt: FAKE_CLOCK_START,
  };
}

function buildPlayer(overrides: Partial<PlayerRecord> = {}): PlayerRecord {
  return {
    id: PLAYER_ID,
    leagueId: LEAGUE_ID,
    firstName: 'Jugador',
    lastName: 'Existente',
    revision: 1,
    createdAt: FAKE_CLOCK_START,
    updatedAt: FAKE_CLOCK_START,
    ...overrides,
  };
}

function buildRosterEntry(overrides: Partial<RosterEntryRecord> = {}): RosterEntryRecord {
  return {
    id: ROSTER_ENTRY_ID,
    leagueId: LEAGUE_ID,
    seasonId: SEASON_ID,
    tournamentId: TOURNAMENT_ID,
    teamEntryId: TEAM_ENTRY_ID,
    teamId: TEAM_ID,
    playerId: PLAYER_ID,
    number: 7,
    positions: [],
    status: 'proposed',
    active: true,
    linkedByCurp: false,
    revision: 1,
    proposedAt: FAKE_CLOCK_START,
    proposedBy: ACTOR_ID,
    createdAt: FAKE_CLOCK_START,
    updatedAt: FAKE_CLOCK_START,
    ...overrides,
  };
}

async function errorOf(operation: Promise<unknown>): Promise<unknown> {
  return operation.then(
    () => {
      throw new Error('expected the operation to fail');
    },
    (error: unknown) => error,
  );
}

describe('RostersService', () => {
  let repository: jest.Mocked<
    Pick<
      RostersRepository,
      | 'createProposed'
      | 'findByPlayer'
      | 'hasActiveNumber'
      | 'findPage'
      | 'findInTeamEntry'
      | 'hasApprovedNumber'
      | 'changeStatus'
    >
  >;
  let tournaments: jest.Mocked<Pick<TournamentsService, 'findById' | 'lockOpenTournament' | 'findByIds'>>;
  let teamEntries: jest.Mocked<Pick<TeamEntriesService, 'findRecord'>>;
  let teams: jest.Mocked<Pick<TeamsService, 'findByIds'>>;
  let players: jest.Mocked<Pick<PlayersService, 'lockForRoster' | 'createInTransaction' | 'findByIds' | 'findById'>>;
  let clock: FakeClock;
  let identities: jest.Mocked<
    Pick<PlayerIdentityService, 'acceptCurp' | 'findPlayerIdByCurp' | 'createForNewPlayer' | 'playerIdsWithCurp'>
  >;
  let record: jest.Mock;
  let runs: number;
  let service: RostersService;

  beforeEach(async () => {
    repository = {
      createProposed: jest.fn((data: CreateRosterEntryData) => Promise.resolve(buildRosterEntry({ ...data }))),
      findByPlayer: jest.fn(() => Promise.resolve<RosterEntryRecord[]>([])),
      hasActiveNumber: jest.fn(() => Promise.resolve(false)),
      findPage: jest.fn(() => Promise.resolve({ items: [buildRosterEntry()], total: 1 })),
      findInTeamEntry: jest.fn(() => Promise.resolve<RosterEntryRecord | null>(buildRosterEntry())),
      hasApprovedNumber: jest.fn(() => Promise.resolve(false)),
      changeStatus: jest.fn((_league: string, _id: string, revision: number, data: RosterStatusChangeData) =>
        Promise.resolve<RosterEntryRecord | null>(
          buildRosterEntry({ ...data, active: data.status === 'approved', revision: revision + 1 }),
        ),
      ),
    };
    tournaments = {
      findById: jest.fn(() => Promise.resolve(buildTournament())),
      lockOpenTournament: jest.fn(() => Promise.resolve(buildTournament())),
      findByIds: jest.fn(() => Promise.resolve([buildTournament()])),
    };
    teamEntries = { findRecord: jest.fn(() => Promise.resolve(buildTeamEntry())) };
    teams = { findByIds: jest.fn(() => Promise.resolve([buildTeam(TEAM_ID), buildTeam(OTHER_TEAM_ID)])) };
    players = {
      lockForRoster: jest.fn(() => Promise.resolve(buildPlayer())),
      createInTransaction: jest.fn(() => Promise.resolve(buildPlayer({ id: '665f1c2e8a1b2c3d4e5f6a7f' }))),
      findByIds: jest.fn(() => Promise.resolve([buildPlayer()])),
      findById: jest.fn(() => Promise.resolve(buildPlayer())),
    };
    clock = new FakeClock();
    identities = {
      acceptCurp: jest.fn(() => FAKE_CURP),
      findPlayerIdByCurp: jest.fn(() => Promise.resolve<string | null>(null)),
      createForNewPlayer: jest.fn(() => Promise.resolve()),
      playerIdsWithCurp: jest.fn(() => Promise.resolve<ReadonlySet<string>>(new Set())),
    };
    record = jest.fn(() => Promise.resolve());
    runs = 0;
    const transactions: Pick<TransactionRunner, 'run'> = {
      run: <T>(work: (session: ClientSession) => Promise<T>): Promise<T> => {
        runs += 1;
        return work(FAKE_SESSION);
      },
    };
    const moduleRef = await Test.createTestingModule({
      providers: [
        RostersService,
        TeamAccessService,
        { provide: RostersRepository, useValue: repository },
        { provide: LeagueContextService, useValue: { assertLeagueExists: () => Promise.resolve() } },
        { provide: TournamentsService, useValue: tournaments },
        { provide: TeamEntriesService, useValue: teamEntries },
        { provide: TeamsService, useValue: teams },
        { provide: PlayersService, useValue: players },
        { provide: PlayerIdentityService, useValue: identities },
        { provide: AuditLogService, useValue: { record } },
        { provide: TransactionRunner, useValue: transactions },
        { provide: Clock, useValue: clock },
      ],
    }).compile();
    service = moduleRef.get(RostersService);
  });

  function propose(input: ProposeRosterEntryInput, caller: AuthenticatedUser = MANAGER): Promise<unknown> {
    return service.propose(LEAGUE_ID, TOURNAMENT_ID, TEAM_ENTRY_ID, input, caller, CONTEXT);
  }

  describe('propose', () => {
    it('locks the tournament and the player before reading its entries, then stores a proposal and records it', async () => {
      const result = await propose(EXISTING);

      expect(tournaments.lockOpenTournament).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);
      expect(players.lockForRoster).toHaveBeenCalledWith(LEAGUE_ID, PLAYER_ID, FAKE_SESSION);
      expect(players.lockForRoster.mock.invocationCallOrder[0]).toBeLessThan(
        repository.findByPlayer.mock.invocationCallOrder[0] ?? 0,
      );
      expect(repository.createProposed).toHaveBeenCalledWith(
        {
          leagueId: LEAGUE_ID,
          seasonId: SEASON_ID,
          tournamentId: TOURNAMENT_ID,
          teamEntryId: TEAM_ENTRY_ID,
          teamId: TEAM_ID,
          playerId: PLAYER_ID,
          number: 7,
          positions: ['pitcher'],
          linkedByCurp: false,
          proposedAt: FAKE_CLOCK_START,
          proposedBy: ACTOR_ID,
        },
        FAKE_SESSION,
      );
      expect(record).toHaveBeenCalledWith(
        {
          action: 'rosterEntry.proposed',
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'rosterEntry',
          entityId: ROSTER_ENTRY_ID,
          changedFields: ['playerId', 'number', 'positions', 'status'],
          reason: 'existing',
        },
        FAKE_SESSION,
      );
      expect(result).toMatchObject({ playerSource: 'existing', player: { lastName: 'Existente', hasCurp: false } });
    });

    it.each([-1, 100, 2.5])('answers 400 ROSTER_NUMBER_INVALID for %d before reading anything', async (number) => {
      const error = await errorOf(propose({ ...EXISTING, number }));

      expect(error).toMatchObject({ code: 'ROSTER_NUMBER_INVALID', status: 400 });
      expect(tournaments.findById).not.toHaveBeenCalled();
    });

    it('answers 403 FORBIDDEN to a manager of another team, without a transaction', async () => {
      const error = await errorOf(propose(EXISTING, OTHER_MANAGER));

      expect(error).toMatchObject({ code: 'FORBIDDEN', status: 403 });
      expect(runs).toBe(0);
    });

    it('answers 403 FORBIDDEN to a scorer', async () => {
      await expect(propose(EXISTING, SCORER)).rejects.toMatchObject({ code: 'FORBIDDEN' });
    });

    it('creates a new player and its CURP in the same transaction', async () => {
      const result = await propose(NEW_WITH_CURP);

      expect(identities.acceptCurp).toHaveBeenCalledWith({
        curp: FAKE_CURP,
        noticeVersion: 'v1',
        noticeAccepted: true,
      });
      expect(identities.findPlayerIdByCurp).toHaveBeenCalledWith(LEAGUE_ID, FAKE_CURP, FAKE_SESSION);
      expect(players.createInTransaction).toHaveBeenCalledWith(
        LEAGUE_ID,
        { firstName: 'Jugador', lastName: 'Prueba' },
        CONTEXT,
        FAKE_SESSION,
      );
      expect(identities.createForNewPlayer).toHaveBeenCalledWith(
        { leagueId: LEAGUE_ID, playerId: '665f1c2e8a1b2c3d4e5f6a7f' },
        FAKE_CURP,
        'v1',
        CONTEXT,
        FAKE_SESSION,
      );
      expect(result).toMatchObject({ playerSource: 'created', player: { hasCurp: true } });
      expect(record).toHaveBeenCalledWith(expect.objectContaining({ reason: 'created' }), FAKE_SESSION);
    });

    it('creates a new player without a CURP and without an identity', async () => {
      const result = await propose(NEW_WITHOUT_CURP);

      expect(identities.acceptCurp).not.toHaveBeenCalled();
      expect(identities.createForNewPlayer).not.toHaveBeenCalled();
      expect(result).toMatchObject({ playerSource: 'created', player: { hasCurp: false } });
    });

    it('links a new player whose CURP the league has to that player, creating nothing', async () => {
      identities.findPlayerIdByCurp.mockResolvedValue(PLAYER_ID);

      const result = await propose(NEW_WITH_CURP, BOARD);

      expect(players.createInTransaction).not.toHaveBeenCalled();
      expect(identities.createForNewPlayer).not.toHaveBeenCalled();
      expect(players.lockForRoster).toHaveBeenCalledWith(LEAGUE_ID, PLAYER_ID, FAKE_SESSION);
      expect(repository.createProposed).toHaveBeenCalledWith(
        expect.objectContaining({ playerId: PLAYER_ID, linkedByCurp: true }),
        FAKE_SESSION,
      );
      expect(result).toMatchObject({
        playerId: PLAYER_ID,
        linkedByCurp: true,
        playerSource: 'matchedByCurp',
        player: { firstName: 'Jugador', hasCurp: true },
      });
      expect(record).toHaveBeenCalledWith(expect.objectContaining({ reason: 'matchedByCurp' }), FAKE_SESSION);
    });

    it('hides from a manager who the player linked by CURP is', async () => {
      identities.findPlayerIdByCurp.mockResolvedValue(PLAYER_ID);

      const result = await propose(NEW_WITH_CURP, MANAGER);

      expect(result).toMatchObject({ playerId: null, player: null, linkedByCurp: true, playerSource: 'matchedByCurp' });
    });

    it('checks the number before looking the CURP up, so a taken number answers the same for any CURP', async () => {
      repository.hasActiveNumber.mockResolvedValue(true);
      identities.findPlayerIdByCurp.mockResolvedValue(PLAYER_ID);
      repository.findByPlayer.mockResolvedValue([buildRosterEntry({ teamEntryId: OTHER_TEAM_ENTRY_ID })]);

      const error = await errorOf(propose(NEW_WITH_CURP));

      expect(error).toMatchObject({ code: 'ROSTER_NUMBER_TAKEN', status: 409 });
      expect(identities.findPlayerIdByCurp).not.toHaveBeenCalled();
      expect(repository.findByPlayer).not.toHaveBeenCalled();
    });

    it('records a rejected proposal with a CURP after the transaction, with the code and never the CURP', async () => {
      identities.findPlayerIdByCurp.mockResolvedValue(PLAYER_ID);
      repository.findByPlayer.mockResolvedValue([buildRosterEntry({ teamEntryId: OTHER_TEAM_ENTRY_ID })]);

      await expect(propose(NEW_WITH_CURP)).rejects.toMatchObject({ code: 'ROSTER_PLAYER_ALREADY_REGISTERED' });

      expect(record).toHaveBeenCalledTimes(1);
      expect(record).toHaveBeenCalledWith({
        action: 'rosterEntry.proposalRejected',
        actorType: 'user',
        actorId: ACTOR_ID,
        organizationId: LEAGUE_ID,
        entityType: 'teamEntry',
        entityId: TEAM_ENTRY_ID,
        reason: 'rosterPlayerAlreadyRegistered',
        requestId: CONTEXT.requestId,
      });
      expect(JSON.stringify(record.mock.calls)).not.toContain(FAKE_CURP);
    });

    it.each([
      ['an existing player chosen by the board', EXISTING, BOARD],
      ['a new player without a CURP', NEW_WITHOUT_CURP, MANAGER],
    ])('records no rejection for %s', async (_case, input, caller) => {
      repository.hasActiveNumber.mockResolvedValue(true);

      await expect(propose(input, caller)).rejects.toMatchObject({ code: 'ROSTER_NUMBER_TAKEN' });

      expect(record).not.toHaveBeenCalled();
    });

    it('records a rejected proposal of an existing player by a manager, which could probe a hidden player', async () => {
      repository.findByPlayer.mockResolvedValue([buildRosterEntry({ teamEntryId: TEAM_ENTRY_ID })]);

      await expect(propose(EXISTING, MANAGER)).rejects.toMatchObject({ code: 'ROSTER_PLAYER_ALREADY_REGISTERED' });

      expect(record).toHaveBeenCalledTimes(1);
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({
          action: 'rosterEntry.proposalRejected',
          entityId: TEAM_ENTRY_ID,
          reason: 'rosterPlayerAlreadyRegistered',
        }),
      );
    });

    it('records no rejection for a request error with a CURP', async () => {
      teamEntries.findRecord.mockRejectedValue(
        new AppError(BASEBALL_ERRORS.TEAM_ENTRY_NOT_FOUND, HttpStatus.NOT_FOUND),
      );

      await expect(propose(NEW_WITH_CURP)).rejects.toMatchObject({ code: 'TEAM_ENTRY_NOT_FOUND' });

      expect(record).not.toHaveBeenCalled();
    });

    it('runs once more when another proposal stored the same CURP first, and links to that player', async () => {
      identities.createForNewPlayer.mockRejectedValueOnce(new DuplicateKeyError(['leagueId', 'curpHash']));
      identities.findPlayerIdByCurp.mockResolvedValueOnce(null).mockResolvedValueOnce(PLAYER_ID);

      const result = await propose(NEW_WITH_CURP);

      expect(runs).toBe(2);
      expect(result).toMatchObject({ playerSource: 'matchedByCurp' });
    });

    it('gives the board the entry the player already has, and a manager only the code', async () => {
      repository.findByPlayer.mockResolvedValue([buildRosterEntry({ teamEntryId: OTHER_TEAM_ENTRY_ID })]);

      const forManager = await errorOf(propose(EXISTING, MANAGER));
      const forBoard = await errorOf(propose(EXISTING, BOARD));

      expect(forManager).toBeInstanceOf(AppError);
      expect(forManager).toMatchObject({ code: 'ROSTER_PLAYER_ALREADY_REGISTERED', status: 409, details: undefined });
      expect(forBoard).toMatchObject({
        code: 'ROSTER_PLAYER_ALREADY_REGISTERED',
        details: { teamEntryId: OTHER_TEAM_ENTRY_ID },
      });
      expect(repository.createProposed).not.toHaveBeenCalled();
    });

    it('answers 409 ROSTER_TRANSFER_LIMIT_REACHED for a released player of another team', async () => {
      repository.findByPlayer.mockResolvedValue([
        buildRosterEntry({ teamEntryId: OTHER_TEAM_ENTRY_ID, status: 'released', active: false }),
      ]);

      await expect(propose(EXISTING)).rejects.toMatchObject({ code: 'ROSTER_TRANSFER_LIMIT_REACHED', status: 409 });
    });

    it('answers 409 ROSTER_ONE_CATEGORY_PER_SEASON when the setting is on', async () => {
      tournaments.lockOpenTournament.mockResolvedValue({
        ...buildTournament(),
        settings: { ...DEFAULT_TOURNAMENT_SETTINGS, oneCategoryPerSeason: true },
      });
      repository.findByPlayer.mockResolvedValue([buildRosterEntry({ tournamentId: '665f1c2e8a1b2c3d4e5f6a7e' })]);

      await expect(propose(EXISTING)).rejects.toMatchObject({ code: 'ROSTER_ONE_CATEGORY_PER_SEASON' });
    });

    it('answers 409 ROSTER_NUMBER_TAKEN when an active player of the team has the number', async () => {
      repository.hasActiveNumber.mockResolvedValue(true);

      await expect(propose(EXISTING)).rejects.toMatchObject({ code: 'ROSTER_NUMBER_TAKEN', status: 409 });
      expect(repository.hasActiveNumber).toHaveBeenCalledWith(LEAGUE_ID, TEAM_ENTRY_ID, 7, FAKE_SESSION);
    });

    it.each([
      [['leagueId', 'tournamentId', 'playerId'], 'ROSTER_PLAYER_ALREADY_REGISTERED'],
      [['leagueId', 'teamEntryId', 'number'], 'ROSTER_NUMBER_TAKEN'],
    ])('turns a violation of the unique index %j into 409 %s without details', async (fields, code) => {
      repository.createProposed.mockRejectedValue(new DuplicateKeyError(fields));

      const error = await errorOf(propose(EXISTING, BOARD));

      expect(error).toMatchObject({ code, status: 409, details: undefined });
    });

    it('passes on a closed tournament and writes nothing', async () => {
      tournaments.lockOpenTournament.mockRejectedValue(
        new AppError(BASEBALL_ERRORS.TOURNAMENT_CLOSED, HttpStatus.CONFLICT),
      );

      await expect(propose(EXISTING)).rejects.toMatchObject({ code: 'TOURNAMENT_CLOSED' });
      expect(repository.createProposed).not.toHaveBeenCalled();
    });
  });

  describe('findPage', () => {
    function findPage(caller: AuthenticatedUser): Promise<unknown> {
      return service.findPage(LEAGUE_ID, TOURNAMENT_ID, TEAM_ENTRY_ID, caller, { page: 1, limit: 20 });
    }

    it.each([
      ['the board', BOARD],
      ['a scorer', SCORER],
      ['a manager of the team', MANAGER],
    ])('lets %s read the roster, each entry with its player and whether it has a CURP', async (_who, caller) => {
      identities.playerIdsWithCurp.mockResolvedValue(new Set([PLAYER_ID]));

      const page = await findPage(caller);

      expect(page).toMatchObject({
        total: 1,
        items: [{ playerId: PLAYER_ID, player: { firstName: 'Jugador', lastName: 'Existente', hasCurp: true } }],
      });
    });

    it('shows a proposed entry linked by CURP with its player to the board only', async () => {
      repository.findPage.mockResolvedValue({ items: [buildRosterEntry({ linkedByCurp: true })], total: 1 });

      const forBoard = await findPage(BOARD);
      const forManager = await findPage(MANAGER);
      const forScorer = await findPage(SCORER);

      expect(forBoard).toMatchObject({ items: [{ playerId: PLAYER_ID, player: { firstName: 'Jugador' } }] });
      expect(forManager).toMatchObject({ items: [{ playerId: null, player: null, linkedByCurp: true }] });
      expect(forScorer).toMatchObject({ items: [{ playerId: null, player: null }] });
    });

    it('shows an approved entry linked by CURP with its player to everyone who reads the roster', async () => {
      repository.findPage.mockResolvedValue({
        items: [buildRosterEntry({ linkedByCurp: true, status: 'approved' })],
        total: 1,
      });

      const page = await findPage(MANAGER);

      expect(page).toMatchObject({ items: [{ playerId: PLAYER_ID, player: { firstName: 'Jugador' } }] });
    });

    it('answers 403 FORBIDDEN to a manager of another team, reading nothing', async () => {
      await expect(findPage(OTHER_MANAGER)).rejects.toMatchObject({ code: 'FORBIDDEN' });
      expect(repository.findPage).not.toHaveBeenCalled();
    });
  });

  describe('changeStatus: decisions', () => {
    const APPROVE: ChangeRosterEntryStatusInput = { status: 'approved', revision: 1 };
    const REJECT: ChangeRosterEntryStatusInput = {
      status: 'rejected',
      revision: 1,
      reason: 'Fake reason: incomplete data',
    };

    function decide(input: ChangeRosterEntryStatusInput, caller: AuthenticatedUser = BOARD): Promise<unknown> {
      return service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, TEAM_ENTRY_ID, ROSTER_ENTRY_ID, input, caller, CONTEXT);
    }

    it.each([
      ['the team manager', MANAGER],
      ['a scorer', SCORER],
    ])('answers 403 FORBIDDEN to %s, reading nothing', async (_who, caller) => {
      await expect(decide(APPROVE, caller)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
      await expect(decide(REJECT, caller)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
      expect(runs).toBe(0);
    });

    it('stores the league date of the approval as `from`, in America/Merida', async () => {
      identities.playerIdsWithCurp.mockResolvedValue(new Set([PLAYER_ID]));
      clock.set(new Date('2026-01-16T05:59:00.000Z'));

      await decide(APPROVE);

      expect(repository.changeStatus).toHaveBeenCalledWith(
        LEAGUE_ID,
        ROSTER_ENTRY_ID,
        1,
        expect.objectContaining({ from: '2026-01-15' }),
        FAKE_SESSION,
      );
    });

    it('approves a proposed entry of a player with a CURP, locking the tournament and the player first', async () => {
      identities.playerIdsWithCurp.mockResolvedValue(new Set([PLAYER_ID]));

      const result = await decide(APPROVE);

      expect(tournaments.lockOpenTournament).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);
      expect(players.lockForRoster).toHaveBeenCalledWith(LEAGUE_ID, PLAYER_ID, FAKE_SESSION);
      expect(repository.changeStatus).toHaveBeenCalledWith(
        LEAGUE_ID,
        ROSTER_ENTRY_ID,
        1,
        { status: 'approved', resolvedAt: FAKE_CLOCK_START, resolvedBy: ACTOR_ID, from: '2026-01-15' },
        FAKE_SESSION,
      );
      expect(record).toHaveBeenCalledWith(
        {
          action: 'rosterEntry.approved',
          actorType: 'user',
          actorId: ACTOR_ID,
          requestId: 'fake-request-1',
          organizationId: LEAGUE_ID,
          entityType: 'rosterEntry',
          entityId: ROSTER_ENTRY_ID,
          changedFields: ['status', 'from'],
          reason: 'withCurp',
        },
        FAKE_SESSION,
      );
      expect(result).toMatchObject({ status: 'approved', active: true, revision: 2, player: { hasCurp: true } });
    });

    it('answers 409 ROSTER_CURP_REQUIRED for a player without a CURP and no exception, writing nothing', async () => {
      await expect(decide(APPROVE)).rejects.toMatchObject({ code: 'ROSTER_CURP_REQUIRED', status: 409 });
      expect(repository.changeStatus).not.toHaveBeenCalled();
      expect(record).not.toHaveBeenCalled();
    });

    it('approves a player without a CURP with the exception the board writes, recorded without its text', async () => {
      const result = await decide({ ...APPROVE, curpExceptionReason: 'Fake reason: document pending' });

      expect(repository.changeStatus).toHaveBeenCalledWith(
        LEAGUE_ID,
        ROSTER_ENTRY_ID,
        1,
        expect.objectContaining({ curpExceptionReason: 'Fake reason: document pending' }),
        FAKE_SESSION,
      );
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({ changedFields: ['status', 'from', 'curpExceptionReason'], reason: 'curpException' }),
        FAKE_SESSION,
      );
      expect(JSON.stringify(record.mock.calls)).not.toContain('document pending');
      expect(result).toMatchObject({ curpExceptionReason: 'Fake reason: document pending' });
    });

    it('stores no exception for a player who has a CURP', async () => {
      identities.playerIdsWithCurp.mockResolvedValue(new Set([PLAYER_ID]));

      await decide({ ...APPROVE, curpExceptionReason: 'Fake reason: not needed' });

      expect(repository.changeStatus).toHaveBeenCalledWith(
        LEAGUE_ID,
        ROSTER_ENTRY_ID,
        1,
        { status: 'approved', resolvedAt: FAKE_CLOCK_START, resolvedBy: ACTOR_ID, from: '2026-01-15' },
        FAKE_SESSION,
      );
    });

    it('answers 409 ROSTER_ENTRY_REVISION_CONFLICT for an older revision, before the status', async () => {
      repository.findInTeamEntry.mockResolvedValue(buildRosterEntry({ revision: 2, status: 'approved' }));

      await expect(decide(APPROVE)).rejects.toMatchObject({ code: 'ROSTER_ENTRY_REVISION_CONFLICT', status: 409 });
    });

    it.each(['approved', 'rejected', 'released'] as const)(
      'answers 409 ROSTER_STATUS_TRANSITION_INVALID for an entry %s',
      async (status) => {
        repository.findInTeamEntry.mockResolvedValue(buildRosterEntry({ status }));

        await expect(decide(REJECT)).rejects.toMatchObject({ code: 'ROSTER_STATUS_TRANSITION_INVALID', status: 409 });
        expect(repository.changeStatus).not.toHaveBeenCalled();
      },
    );

    it('answers 404 ROSTER_ENTRY_NOT_FOUND for an entry that is not in the team entry', async () => {
      repository.findInTeamEntry.mockResolvedValue(null);

      await expect(decide(APPROVE)).rejects.toMatchObject({ code: 'ROSTER_ENTRY_NOT_FOUND', status: 404 });
    });

    it('checks the rules again without the entry itself', async () => {
      identities.playerIdsWithCurp.mockResolvedValue(new Set([PLAYER_ID]));
      repository.findByPlayer.mockResolvedValue([buildRosterEntry()]);

      await expect(decide(APPROVE)).resolves.toMatchObject({ status: 'approved' });
    });

    it('answers 409 ROSTER_ONE_CATEGORY_PER_SEASON when the player became active in another tournament of the season', async () => {
      identities.playerIdsWithCurp.mockResolvedValue(new Set([PLAYER_ID]));
      tournaments.lockOpenTournament.mockResolvedValue({
        ...buildTournament(),
        settings: { ...DEFAULT_TOURNAMENT_SETTINGS, oneCategoryPerSeason: true },
      });
      repository.findByPlayer.mockResolvedValue([
        buildRosterEntry(),
        buildRosterEntry({ id: '665f1c2e8a1b2c3d4e5f6a90', tournamentId: '665f1c2e8a1b2c3d4e5f6a91' }),
      ]);

      await expect(decide(APPROVE)).rejects.toMatchObject({ code: 'ROSTER_ONE_CATEGORY_PER_SEASON' });
    });

    it('answers 409 ROSTER_NUMBER_TAKEN when another approved player of the team has the number', async () => {
      identities.playerIdsWithCurp.mockResolvedValue(new Set([PLAYER_ID]));
      repository.hasApprovedNumber.mockResolvedValue(true);

      await expect(decide(APPROVE)).rejects.toMatchObject({ code: 'ROSTER_NUMBER_TAKEN' });
      expect(repository.hasApprovedNumber).toHaveBeenCalledWith(
        LEAGUE_ID,
        TEAM_ENTRY_ID,
        7,
        ROSTER_ENTRY_ID,
        FAKE_SESSION,
      );
    });

    it('turns the unique index of approved numbers into 409 ROSTER_NUMBER_TAKEN', async () => {
      identities.playerIdsWithCurp.mockResolvedValue(new Set([PLAYER_ID]));
      repository.changeStatus.mockRejectedValue(new DuplicateKeyError(['leagueId', 'teamEntryId', 'number']));

      await expect(decide(APPROVE)).rejects.toMatchObject({ code: 'ROSTER_NUMBER_TAKEN', status: 409 });
    });

    it('answers 409 ROSTER_ENTRY_REVISION_CONFLICT when the guarded write finds nothing', async () => {
      repository.changeStatus.mockResolvedValue(null);

      await expect(decide(REJECT)).rejects.toMatchObject({ code: 'ROSTER_ENTRY_REVISION_CONFLICT' });
    });

    it('rejects with the reason for the team and records it without the text, whatever the CURP', async () => {
      const result = await decide(REJECT);

      expect(repository.changeStatus).toHaveBeenCalledWith(
        LEAGUE_ID,
        ROSTER_ENTRY_ID,
        1,
        {
          status: 'rejected',
          resolvedAt: FAKE_CLOCK_START,
          resolvedBy: ACTOR_ID,
          reason: 'Fake reason: incomplete data',
        },
        FAKE_SESSION,
      );
      expect(record).toHaveBeenCalledWith(
        expect.objectContaining({ action: 'rosterEntry.rejected', changedFields: ['status', 'reason'] }),
        FAKE_SESSION,
      );
      expect(JSON.stringify(record.mock.calls)).not.toContain('incomplete data');
      expect(result).toMatchObject({ status: 'rejected', active: false, reason: 'Fake reason: incomplete data' });
      expect(repository.hasApprovedNumber).not.toHaveBeenCalled();
    });

    it('passes on a closed tournament and writes nothing', async () => {
      tournaments.lockOpenTournament.mockRejectedValue(
        new AppError(BASEBALL_ERRORS.TOURNAMENT_CLOSED, HttpStatus.CONFLICT),
      );

      await expect(decide(REJECT)).rejects.toMatchObject({ code: 'TOURNAMENT_CLOSED' });
      expect(repository.changeStatus).not.toHaveBeenCalled();
    });
  });

  describe('changeStatus: release', () => {
    const RELEASE: ChangeRosterEntryStatusInput = {
      status: 'released',
      revision: 2,
      reason: 'Fake reason: moved away',
    };

    beforeEach(() => {
      repository.findInTeamEntry.mockResolvedValue(
        buildRosterEntry({ status: 'approved', revision: 2, from: '2026-01-10' }),
      );
    });

    function release(caller: AuthenticatedUser, input: ChangeRosterEntryStatusInput = RELEASE): Promise<unknown> {
      return service.changeStatus(LEAGUE_ID, TOURNAMENT_ID, TEAM_ENTRY_ID, ROSTER_ENTRY_ID, input, caller, CONTEXT);
    }

    it.each([
      ['the board', BOARD],
      ['the team manager', MANAGER],
    ])(
      'lets %s release an approved entry with the reason, the date and who, recorded without the text',
      async (_who, caller) => {
        clock.set(new Date('2026-02-01T05:30:00.000Z'));

        const result = await release(caller);

        expect(tournaments.lockOpenTournament).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_ID, FAKE_SESSION);
        expect(players.lockForRoster).toHaveBeenCalledWith(LEAGUE_ID, PLAYER_ID, FAKE_SESSION);
        expect(repository.changeStatus).toHaveBeenCalledWith(
          LEAGUE_ID,
          ROSTER_ENTRY_ID,
          2,
          {
            status: 'released',
            releasedAt: new Date('2026-02-01T05:30:00.000Z'),
            releasedBy: ACTOR_ID,
            to: '2026-01-31',
            reason: 'Fake reason: moved away',
          },
          FAKE_SESSION,
        );
        expect(record).toHaveBeenCalledWith(
          expect.objectContaining({
            action: 'rosterEntry.released',
            entityType: 'rosterEntry',
            entityId: ROSTER_ENTRY_ID,
            changedFields: ['status', 'reason', 'to'],
          }),
          FAKE_SESSION,
        );
        expect(JSON.stringify(record.mock.calls)).not.toContain('moved away');
        expect(result).toMatchObject({ status: 'released', active: false, to: '2026-01-31' });
        expect(repository.hasApprovedNumber).not.toHaveBeenCalled();
      },
    );

    it.each([
      ['a manager of another team', OTHER_MANAGER],
      ['a scorer', SCORER],
    ])('answers 403 FORBIDDEN to %s, reading nothing', async (_who, caller) => {
      await expect(release(caller)).rejects.toMatchObject({ code: 'FORBIDDEN', status: 403 });
      expect(runs).toBe(0);
    });

    it.each(['proposed', 'rejected', 'released'] as const)(
      'answers 409 ROSTER_STATUS_TRANSITION_INVALID for an entry %s: only an approved one is released',
      async (status) => {
        repository.findInTeamEntry.mockResolvedValue(buildRosterEntry({ status, revision: 2 }));

        await expect(release(MANAGER)).rejects.toMatchObject({ code: 'ROSTER_STATUS_TRANSITION_INVALID' });
        expect(repository.changeStatus).not.toHaveBeenCalled();
      },
    );

    it('answers 409 ROSTER_ENTRY_REVISION_CONFLICT for an older revision', async () => {
      await expect(release(MANAGER, { ...RELEASE, revision: 1 })).rejects.toMatchObject({
        code: 'ROSTER_ENTRY_REVISION_CONFLICT',
      });
    });

    it('gives the manager the released entry without the reason of a CURP exception', async () => {
      repository.findInTeamEntry.mockResolvedValue(
        buildRosterEntry({ status: 'approved', revision: 2, curpExceptionReason: 'Fake reason: pending' }),
      );
      repository.changeStatus.mockResolvedValue(
        buildRosterEntry({
          status: 'released',
          active: false,
          revision: 3,
          curpExceptionReason: 'Fake reason: pending',
        }),
      );

      await expect(release(MANAGER)).resolves.not.toHaveProperty('curpExceptionReason');
    });

    it('names to the manager a released player who was linked by CURP: it was approved before', async () => {
      repository.changeStatus.mockResolvedValue(
        buildRosterEntry({ status: 'released', active: false, revision: 3, linkedByCurp: true }),
      );

      await expect(release(MANAGER)).resolves.toMatchObject({ playerId: PLAYER_ID, player: { id: PLAYER_ID } });
    });
  });

  describe('findPlayerHistory', () => {
    const OTHER_ENTRY = '665f1c2e8a1b2c3d4e5f6a92';
    const HIDDEN_ENTRY = '665f1c2e8a1b2c3d4e5f6a93';

    beforeEach(() => {
      repository.findByPlayer.mockResolvedValue([
        buildRosterEntry({ status: 'released', active: false, from: '2026-01-10', to: '2026-01-20' }),
        buildRosterEntry({
          id: OTHER_ENTRY,
          teamId: OTHER_TEAM_ID,
          teamEntryId: OTHER_TEAM_ENTRY_ID,
          status: 'approved',
        }),
        buildRosterEntry({ id: HIDDEN_ENTRY, linkedByCurp: true, status: 'rejected', active: false }),
      ]);
    });

    function history(
      caller: AuthenticatedUser,
      page = 1,
      limit = 20,
    ): Promise<{ items: { id: string }[]; total: number }> {
      return service.findPlayerHistory(LEAGUE_ID, PLAYER_ID, caller, { page, limit });
    }

    it('gives the board every entry, newest first, with its tournament and team names', async () => {
      const page = await history(BOARD);

      expect(page.items.map(({ id }) => id)).toEqual([HIDDEN_ENTRY, OTHER_ENTRY, ROSTER_ENTRY_ID]);
      expect(page).toMatchObject({ total: 3, page: 1, limit: 20 });
      expect(page.items[2]).toMatchObject({
        tournament: { id: TOURNAMENT_ID, name: 'Fake Tournament' },
        team: { id: TEAM_ID, name: 'Fake Team' },
        from: '2026-01-10',
        to: '2026-01-20',
      });
    });

    it('gives a scorer every entry but the hidden one', async () => {
      const page = await history(SCORER);

      expect(page.items.map(({ id }) => id)).toEqual([OTHER_ENTRY, ROSTER_ENTRY_ID]);
      expect(page.total).toBe(2);
    });

    it('gives a manager only the entries of its own teams that name the player', async () => {
      expect((await history(MANAGER)).items.map(({ id }) => id)).toEqual([ROSTER_ENTRY_ID]);
      expect((await history(OTHER_MANAGER)).items.map(({ id }) => id)).toEqual([OTHER_ENTRY]);
    });

    it('pages in memory and counts only what the caller sees', async () => {
      const page = await history(BOARD, 2, 2);

      expect(page.items.map(({ id }) => id)).toEqual([ROSTER_ENTRY_ID]);
      expect(page.total).toBe(3);
    });

    it('passes on 404 PLAYER_NOT_FOUND, reading no entry', async () => {
      players.findById.mockRejectedValue(new AppError(BASEBALL_ERRORS.PLAYER_NOT_FOUND, HttpStatus.NOT_FOUND));

      await expect(history(BOARD)).rejects.toMatchObject({ code: 'PLAYER_NOT_FOUND' });
      expect(repository.findByPlayer).not.toHaveBeenCalled();
    });

    it('fails on an entry whose tournament or team is missing (a broken invariant)', async () => {
      teams.findByIds.mockResolvedValue([]);

      await expect(history(BOARD)).rejects.toThrow('missing tournament or team');
    });
  });

  describe('curp exception visibility', () => {
    it('gives the reason of a CURP exception to the board only', async () => {
      repository.findPage.mockResolvedValue({
        items: [buildRosterEntry({ status: 'approved', curpExceptionReason: 'Fake reason: pending' })],
        total: 1,
      });

      const forBoard = await service.findPage(LEAGUE_ID, TOURNAMENT_ID, TEAM_ENTRY_ID, BOARD, { page: 1, limit: 20 });
      const forManager = await service.findPage(LEAGUE_ID, TOURNAMENT_ID, TEAM_ENTRY_ID, MANAGER, {
        page: 1,
        limit: 20,
      });

      expect(forBoard.items[0]).toMatchObject({ curpExceptionReason: 'Fake reason: pending' });
      expect(forManager.items[0]).not.toHaveProperty('curpExceptionReason');
    });
  });
});
