import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  CATEGORY_LIMITS,
  SEASON_LIMITS,
  SEASON_YEAR_LIMITS,
  TEAM_LIMITS,
  TOURNAMENT_LIMITS,
  VENUE_LIMITS,
  SPORTS,
  type CategoryResponse,
  type CreateSeasonRequest,
  type CreateTournamentRequest,
  type CreateVenueRequest,
  type GeoLocation,
  type SeasonResponse,
  type Sport,
  type TeamResponse,
  type TournamentResponse,
  type UpdateCategoryRequest,
  type UpdateSeasonRequest,
  type UpdateTeamRequest,
  type UpdateTournamentRequest,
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

  it('limits team names to 1-60 characters', () => {
    expect(TEAM_LIMITS).toEqual({ name: { minLength: 1, maxLength: 60 } });
  });
});

describe('entity shapes', () => {
  it('gives every response an id, the league and ISO timestamps', () => {
    expectTypeOf<CategoryResponse>().toExtend<LeagueRecord>();
    expectTypeOf<SeasonResponse>().toExtend<LeagueRecord>();
    expectTypeOf<TournamentResponse>().toExtend<LeagueRecord>();
    expectTypeOf<VenueResponse>().toExtend<LeagueRecord>();
    expectTypeOf<TeamResponse>().toExtend<LeagueRecord>();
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

  it('deactivates categories, venues and teams through their update', () => {
    expectTypeOf<UpdateCategoryRequest['active']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<UpdateVenueRequest['active']>().toEqualTypeOf<boolean | undefined>();
    expectTypeOf<UpdateTeamRequest['active']>().toEqualTypeOf<boolean | undefined>();
  });

  it('removes the location of a venue with null on update, never on create', () => {
    expectTypeOf<UpdateVenueRequest['location']>().toEqualTypeOf<GeoLocation | null | undefined>();
    expectTypeOf<CreateVenueRequest['location']>().toEqualTypeOf<GeoLocation | undefined>();
    expectTypeOf<UpdateVenueRequest['address']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<GeoLocation>().toEqualTypeOf<{ readonly latitude: number; readonly longitude: number }>();
  });
});
