import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  CATEGORY_LIMITS,
  HANDEDNESS,
  PLAYER_LIMITS,
  SEASON_LIMITS,
  SEASON_YEAR_LIMITS,
  TEAM_ENTRY_STATUSES,
  TEAM_LIMITS,
  TOURNAMENT_LIMITS,
  UMPIRE_LIMITS,
  VENUE_LIMITS,
  SPORTS,
  type CategoryResponse,
  type CreatePlayerRequest,
  type CreateSeasonRequest,
  type CreateTournamentRequest,
  type CreateVenueRequest,
  type GeoLocation,
  type Handedness,
  type PlayerResponse,
  type SeasonResponse,
  type Sport,
  type TeamEntryStatus,
  type TeamResponse,
  type TournamentResponse,
  type UmpireResponse,
  type UpdateCategoryRequest,
  type UpdatePlayerRequest,
  type UpdateSeasonRequest,
  type UpdateTeamRequest,
  type UpdateTournamentRequest,
  type UpdateUmpireRequest,
  type UpdateVenueRequest,
  type VenueResponse,
} from '../../src/baseball/index.js';

interface LeagueRecord {
  readonly id: string;
  readonly leagueId: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

describe('SPORTS', () => {
  it('only has baseball', () => {
    expect(SPORTS).toEqual({ BASEBALL: 'baseball' });
    expectTypeOf<Sport>().toEqualTypeOf<'baseball'>();
  });
});

describe('HANDEDNESS', () => {
  it('has the stored values right, left and switch', () => {
    expect(Object.values(HANDEDNESS)).toEqual(['right', 'left', 'switch']);
    expectTypeOf<Handedness>().toEqualTypeOf<'right' | 'left' | 'switch'>();
  });
});

describe('TEAM_ENTRY_STATUSES', () => {
  it('has only the stored value active for now', () => {
    expect(TEAM_ENTRY_STATUSES).toEqual({ ACTIVE: 'active' });
    expectTypeOf<TeamEntryStatus>().toEqualTypeOf<'active'>();
  });
});

describe('SEASON_YEAR_LIMITS', () => {
  it('accepts years from 2000 to 2100', () => {
    expect(SEASON_YEAR_LIMITS).toEqual({ min: 2000, max: 2100 });
  });
});

describe('text limits', () => {
  it('limits category names to 1-60 and descriptions to 300 characters', () => {
    expect(CATEGORY_LIMITS).toEqual({ name: { minLength: 1, maxLength: 60 }, description: { maxLength: 300 } });
  });

  it('limits season names to 1-60 characters', () => {
    expect(SEASON_LIMITS).toEqual({ name: { minLength: 1, maxLength: 60 } });
  });

  it('limits tournament names to 1-80 characters', () => {
    expect(TOURNAMENT_LIMITS).toEqual({ name: { minLength: 1, maxLength: 80 } });
  });

  it('limits venue names, addresses and coordinates', () => {
    expect(VENUE_LIMITS).toEqual({
      name: { minLength: 1, maxLength: 80 },
      address: { maxLength: 200 },
      latitude: { min: -90, max: 90 },
      longitude: { min: -180, max: 180 },
    });
  });

  it('limits umpire names to 1-80 characters', () => {
    expect(UMPIRE_LIMITS).toEqual({ name: { minLength: 1, maxLength: 80 } });
  });

  it('limits team names to 1-60 characters', () => {
    expect(TEAM_LIMITS).toEqual({ name: { minLength: 1, maxLength: 60 } });
  });

  it('limits player names to 1-80 characters and lets a search hold the longest full name', () => {
    expect(PLAYER_LIMITS.firstName).toEqual({ minLength: 1, maxLength: 80 });
    expect(PLAYER_LIMITS.lastName).toEqual({ minLength: 1, maxLength: 80 });
    expect(PLAYER_LIMITS.search.maxLength).toBe(
      PLAYER_LIMITS.firstName.maxLength + 1 + PLAYER_LIMITS.lastName.maxLength,
    );
  });
});

describe('entity shapes', () => {
  it('gives every response an id, the league and ISO timestamps', () => {
    expectTypeOf<CategoryResponse>().toExtend<LeagueRecord>();
    expectTypeOf<SeasonResponse>().toExtend<LeagueRecord>();
    expectTypeOf<TournamentResponse>().toExtend<LeagueRecord>();
    expectTypeOf<VenueResponse>().toExtend<LeagueRecord>();
    expectTypeOf<UmpireResponse>().toExtend<LeagueRecord>();
    expectTypeOf<TeamResponse>().toExtend<LeagueRecord>();
    expectTypeOf<PlayerResponse>().toExtend<LeagueRecord>();
  });

  it('updates a player only with the revision it was read at, and clears bats and throws with an empty text', () => {
    expectTypeOf<UpdatePlayerRequest['revision']>().toEqualTypeOf<number>();
    expectTypeOf<CreatePlayerRequest>().not.toHaveProperty('revision');
    expectTypeOf<UpdatePlayerRequest['bats']>().toEqualTypeOf<Handedness | '' | undefined>();
    expectTypeOf<PlayerResponse['bats']>().toEqualTypeOf<Handedness | undefined>();
  });

  it('creates a season with a year and an optional name and only renames it', () => {
    expectTypeOf<CreateSeasonRequest>().toEqualTypeOf<{ readonly name?: string; readonly year: number }>();
    expectTypeOf<UpdateSeasonRequest>().toEqualTypeOf<{ readonly name?: string }>();
    expectTypeOf<SeasonResponse['name']>().toEqualTypeOf<string | undefined>();
  });

  it('does not move a tournament to another season through an update', () => {
    expectTypeOf<CreateTournamentRequest>().toHaveProperty('seasonId');
    expectTypeOf<UpdateTournamentRequest>().not.toHaveProperty('seasonId');
    expectTypeOf<UpdateTournamentRequest>().toHaveProperty('startsOn');
  });

  it('deactivates categories, venues, umpires and teams through their update', () => {
    expectTypeOf<UpdateCategoryRequest['active']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<UpdateVenueRequest['active']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<UpdateUmpireRequest['active']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<UpdateTeamRequest['active']>().toEqualTypeOf<boolean | undefined>();
  });

  it('removes the location of a venue with null on update, never on create', () => {
    expectTypeOf<UpdateVenueRequest['location']>().toEqualTypeOf<GeoLocation | null | undefined>();
    expectTypeOf<CreateVenueRequest['location']>().toEqualTypeOf<GeoLocation | undefined>();
    expectTypeOf<UpdateVenueRequest['address']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<GeoLocation>().toEqualTypeOf<{ readonly latitude: number; readonly longitude: number }>();
  });
});
