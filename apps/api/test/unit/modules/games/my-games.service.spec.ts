import {
  DEFAULT_TOURNAMENT_SETTINGS,
  LEAGUE_ROLES,
  TOURNAMENT_STATUSES,
} from '@baseball-tournaments/contracts/baseball';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Test } from '@nestjs/testing';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import type { Page, PageRequest } from '../../../../src/common/database/page';
import { OrganizationsService } from '../../../../src/core/organizations/organizations.service';
import { ListMyGamesQueryDto, toMyGamesFilter } from '../../../../src/modules/games/dto/list-my-games-query.dto';
import { toMyGameResponse } from '../../../../src/modules/games/dto/my-game-response.dto';
import { GamesRepository } from '../../../../src/modules/games/games.repository';
import type { GameRecord, MyGamesFilter } from '../../../../src/modules/games/games.types';
import { MyGamesService } from '../../../../src/modules/games/my-games.service';
import { TeamEntriesService } from '../../../../src/modules/team-entries/team-entries.service';
import type { TeamEntryView } from '../../../../src/modules/team-entries/team-entries.types';
import { TournamentsService } from '../../../../src/modules/tournaments/tournaments.service';
import type { TournamentRecord } from '../../../../src/modules/tournaments/tournaments.types';
import { VenuesService } from '../../../../src/modules/venues/venues.service';
import type { VenueRecord } from '../../../../src/modules/venues/venues.types';

const LEAGUE_ID = '665f1c2e8a1b2c3d4e5f6a70';
const SCORER_ID = '665f1c2e8a1b2c3d4e5f6a71';
const TOURNAMENT_A = '665f1c2e8a1b2c3d4e5f6a72';
const TOURNAMENT_B = '665f1c2e8a1b2c3d4e5f6a73';
const VENUE_ID = '665f1c2e8a1b2c3d4e5f6a75';
const CREATED_AT = new Date('2027-01-15T10:00:00.000Z');
const REQUEST: PageRequest = { page: 2, limit: 5 };
const DEFAULT_FILTER: MyGamesFilter = { statuses: ['scheduled', 'returned', 'submitted'] };

function buildGame(id: string, tournamentId: string, overrides: Partial<GameRecord> = {}): GameRecord {
  return {
    id,
    leagueId: LEAGUE_ID,
    tournamentId,
    homeEntryId: `${id.slice(0, 22)}a1`,
    awayEntryId: `${id.slice(0, 22)}a2`,
    venueId: VENUE_ID,
    startsAt: new Date('2027-03-07T16:00:00.000Z'),
    umpireIds: ['665f1c2e8a1b2c3d4e5f6a99'],
    scorerId: SCORER_ID,
    status: 'scheduled',
    revision: 3,
    changeHistory: [],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function buildTournament(id: string, name: string): TournamentRecord {
  return {
    id,
    leagueId: LEAGUE_ID,
    seasonId: '665f1c2e8a1b2c3d4e5f6a77',
    categoryId: '665f1c2e8a1b2c3d4e5f6a78',
    name,
    slug: name.toLowerCase().replaceAll(' ', '-'),
    sport: 'baseball',
    status: TOURNAMENT_STATUSES.ACTIVE,
    startsOn: '2027-03-01',
    endsOn: '2027-07-31',
    settings: DEFAULT_TOURNAMENT_SETTINGS,
    changeHistory: [],
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

function buildSide(id: string, tournamentId: string, name: string): TeamEntryView {
  return {
    id,
    leagueId: LEAGUE_ID,
    tournamentId,
    teamId: `${id.slice(0, 22)}ff`,
    joinedOn: '2027-01-15',
    status: 'active',
    team: { id: `${id.slice(0, 22)}ff`, name, slug: 'fake-team', colors: { primary: '#aa0000' } },
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

const VENUE: VenueRecord = {
  id: VENUE_ID,
  leagueId: LEAGUE_ID,
  name: 'Fake Ballpark',
  active: true,
  createdAt: CREATED_AT,
  updatedAt: CREATED_AT,
};

const GAME_A = buildGame('665f1c2e8a1b2c3d4e5f6b01', TOURNAMENT_A);
const GAME_B = buildGame('665f1c2e8a1b2c3d4e5f6b02', TOURNAMENT_B, { status: 'returned' });

describe('MyGamesService', () => {
  let service: MyGamesService;
  let repository: { findPageOfScorer: jest.Mock<GamesRepository['findPageOfScorer']> };
  let organizations: { hasActiveMembership: jest.Mock<OrganizationsService['hasActiveMembership']> };
  let entries: { findViews: jest.Mock<TeamEntriesService['findViews']> };
  let tournaments: {
    findByIds: jest.Mock<TournamentsService['findByIds']>;
    findOpenIds: jest.Mock<TournamentsService['findOpenIds']>;
  };
  let venues: { findByIds: jest.Mock<VenuesService['findByIds']> };

  beforeEach(async () => {
    repository = {
      findPageOfScorer: jest.fn(() => Promise.resolve<Page<GameRecord>>({ items: [GAME_A, GAME_B], total: 7 })),
    };
    organizations = { hasActiveMembership: jest.fn(() => Promise.resolve(true)) };
    entries = {
      findViews: jest.fn((_leagueId: string, tournamentId: string, ids: readonly string[]) =>
        Promise.resolve(ids.map((id) => buildSide(id, tournamentId, `Fake Team ${id.slice(-2)}`))),
      ),
    };
    tournaments = {
      findByIds: jest.fn(() =>
        Promise.resolve([
          buildTournament(TOURNAMENT_A, 'Fake Aluminum Cup'),
          buildTournament(TOURNAMENT_B, 'Fake Cup'),
        ]),
      ),
      findOpenIds: jest.fn(() => Promise.resolve([TOURNAMENT_A, TOURNAMENT_B])),
    };
    venues = { findByIds: jest.fn(() => Promise.resolve([VENUE])) };
    const moduleRef = await Test.createTestingModule({
      providers: [
        MyGamesService,
        { provide: GamesRepository, useValue: repository },
        { provide: OrganizationsService, useValue: organizations },
        { provide: TeamEntriesService, useValue: entries },
        { provide: TournamentsService, useValue: tournaments },
        { provide: VenuesService, useValue: venues },
      ],
    }).compile();
    service = moduleRef.get(MyGamesService);
  });

  it('lists the page of the caller’s games with their tournament, teams and venue', async () => {
    const page = await service.findPage(LEAGUE_ID, SCORER_ID, DEFAULT_FILTER, REQUEST);

    expect(repository.findPageOfScorer).toHaveBeenCalledWith(
      LEAGUE_ID,
      SCORER_ID,
      [TOURNAMENT_A, TOURNAMENT_B],
      DEFAULT_FILTER,
      REQUEST,
    );
    expect(page).toMatchObject({ total: 7, page: 2, limit: 5 });
    expect(page.items.map(({ id, status, tournament }) => ({ id, status, tournament }))).toEqual([
      { id: GAME_A.id, status: 'scheduled', tournament: { id: TOURNAMENT_A, name: 'Fake Aluminum Cup' } },
      { id: GAME_B.id, status: 'returned', tournament: { id: TOURNAMENT_B, name: 'Fake Cup' } },
    ]);
    expect(page.items[0]).toMatchObject({
      revision: 3,
      venue: { id: VENUE_ID, name: 'Fake Ballpark' },
      home: { entryId: GAME_A.homeEntryId, team: { name: 'Fake Team a1' } },
      away: { entryId: GAME_A.awayEntryId, team: { name: 'Fake Team a2' } },
    });
  });

  it('reads the entries of each tournament of the page apart, the tournaments and venues once', async () => {
    await service.findPage(LEAGUE_ID, SCORER_ID, DEFAULT_FILTER, REQUEST);

    expect(entries.findViews).toHaveBeenCalledTimes(2);
    expect(entries.findViews).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_A, [GAME_A.homeEntryId, GAME_A.awayEntryId]);
    expect(entries.findViews).toHaveBeenCalledWith(LEAGUE_ID, TOURNAMENT_B, [GAME_B.homeEntryId, GAME_B.awayEntryId]);
    expect(tournaments.findByIds).toHaveBeenCalledWith(LEAGUE_ID, [TOURNAMENT_A, TOURNAMENT_B]);
    expect(venues.findByIds).toHaveBeenCalledWith(LEAGUE_ID, [VENUE_ID]);
  });

  it('checks the caller still holds an active scorer membership of the league', async () => {
    await service.findPage(LEAGUE_ID, SCORER_ID, DEFAULT_FILTER, REQUEST);

    expect(organizations.hasActiveMembership).toHaveBeenCalledWith(LEAGUE_ID, SCORER_ID, LEAGUE_ROLES.SCORER);
  });

  it('answers an empty page, without reading games, when the scorer membership is gone', async () => {
    organizations.hasActiveMembership.mockResolvedValue(false);

    const page = await service.findPage(LEAGUE_ID, SCORER_ID, DEFAULT_FILTER, REQUEST);

    expect(page).toEqual({ items: [], total: 0, page: 2, limit: 5 });
    expect(repository.findPageOfScorer).not.toHaveBeenCalled();
  });

  it('asks only for the games of the league’s open tournaments', async () => {
    tournaments.findOpenIds.mockResolvedValue([TOURNAMENT_B]);

    await service.findPage(LEAGUE_ID, SCORER_ID, DEFAULT_FILTER, REQUEST);

    expect(tournaments.findOpenIds).toHaveBeenCalledWith(LEAGUE_ID);
    expect(repository.findPageOfScorer).toHaveBeenCalledWith(
      LEAGUE_ID,
      SCORER_ID,
      [TOURNAMENT_B],
      DEFAULT_FILTER,
      REQUEST,
    );
  });

  it('answers an empty page, without reading games, when the league has no open tournament', async () => {
    tournaments.findOpenIds.mockResolvedValue([]);

    const page = await service.findPage(LEAGUE_ID, SCORER_ID, DEFAULT_FILTER, REQUEST);

    expect(page).toEqual({ items: [], total: 0, page: 2, limit: 5 });
    expect(repository.findPageOfScorer).not.toHaveBeenCalled();
  });

  it('reads no references for an empty page but keeps the total', async () => {
    repository.findPageOfScorer.mockResolvedValue({ items: [], total: 3 });

    const page = await service.findPage(LEAGUE_ID, SCORER_ID, DEFAULT_FILTER, REQUEST);

    expect(page).toEqual({ items: [], total: 3, page: 2, limit: 5 });
    expect(entries.findViews).not.toHaveBeenCalled();
    expect(tournaments.findByIds).not.toHaveBeenCalled();
  });

  it('fails as a broken invariant when a game points to a missing tournament', async () => {
    tournaments.findByIds.mockResolvedValue([]);

    await expect(service.findPage(LEAGUE_ID, SCORER_ID, DEFAULT_FILTER, REQUEST)).rejects.toThrow(
      'A game points to a missing tournament',
    );
  });

  it('fails as a broken invariant when the repository returns a status outside my games', async () => {
    repository.findPageOfScorer.mockResolvedValue({
      items: [buildGame(GAME_A.id, TOURNAMENT_A, { status: 'postponed' })],
      total: 1,
    });

    await expect(service.findPage(LEAGUE_ID, SCORER_ID, DEFAULT_FILTER, REQUEST)).rejects.toThrow(
      'My games listed a game with another status',
    );
  });

  it('maps a view to a response without umpires, history or scorer, with the league date and time', async () => {
    const [view] = (await service.findPage(LEAGUE_ID, SCORER_ID, DEFAULT_FILTER, REQUEST)).items;
    if (view === undefined) throw new Error('expected a game');

    const response = toMyGameResponse(view);

    expect(Object.keys(response).sort()).toEqual(
      ['away', 'home', 'id', 'revision', 'startDate', 'startTime', 'startsAt', 'status', 'tournament', 'venue'].sort(),
    );
    expect(response).toMatchObject({
      startsAt: '2027-03-07T16:00:00.000Z',
      startDate: '2027-03-07',
      startTime: '10:00',
    });
  });
});

describe('ListMyGamesQueryDto', () => {
  it('lists scheduled, returned and submitted games without a status', () => {
    const dto = plainToInstance(ListMyGamesQueryDto, {});

    expect(validateSync(dto)).toEqual([]);
    expect(toMyGamesFilter(dto)).toEqual(DEFAULT_FILTER);
  });

  it.each(['scheduled', 'returned', 'submitted', 'published'])('filters by %s alone', (status) => {
    const dto = plainToInstance(ListMyGamesQueryDto, { status });

    expect(validateSync(dto)).toEqual([]);
    expect(toMyGamesFilter(dto)).toEqual({ statuses: [status] });
  });

  it.each(['postponed', 'cancelled', 'unknown', ''])('rejects the status %j with isIn', (status) => {
    const errors = validateSync(plainToInstance(ListMyGamesQueryDto, { status }));

    expect(errors.map((error) => Object.keys(error.constraints ?? {}))).toEqual([['isIn']]);
  });
});
