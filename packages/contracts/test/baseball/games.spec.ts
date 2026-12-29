import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  GAME_LIMITS,
  GAME_MIN_GAP_MINUTES,
  GAME_STATUSES,
  type CreateGameRequest,
  type GameConflictDetails,
  type GameResponse,
  type GameStatus,
  type ListGamesQuery,
  type TeamEntryTeam,
} from '../../src/baseball/index.js';

describe('GAME_STATUSES', () => {
  it('has only the scheduling statuses for now', () => {
    expect(Object.values(GAME_STATUSES)).toEqual(['scheduled', 'postponed', 'cancelled']);
    expectTypeOf<GameStatus>().toEqualTypeOf<'scheduled' | 'postponed' | 'cancelled'>();
  });
});

describe('GAME_LIMITS', () => {
  it('limits the reason of a change to 1-300 characters', () => {
    expect(GAME_LIMITS).toEqual({ reason: { minLength: 1, maxLength: 300 } });
  });
});

describe('GAME_MIN_GAP_MINUTES', () => {
  it('keeps two games of a team or a venue two hours apart', () => {
    expect(GAME_MIN_GAP_MINUTES).toBe(120);
  });
});

describe('game shapes', () => {
  it('names the clashing game and its tournament in the details of a busy conflict', () => {
    expectTypeOf<GameConflictDetails['gameId']>().toEqualTypeOf<string>();
    expectTypeOf<GameConflictDetails['tournamentId']>().toEqualTypeOf<string>();
  });

  it('schedules a game with two entries, a league date and time and a venue', () => {
    expectTypeOf<CreateGameRequest>().toEqualTypeOf<{
      readonly homeEntryId: string;
      readonly awayEntryId: string;
      readonly startDate: string;
      readonly startTime: string;
      readonly venueId: string;
    }>();
  });

  it('returns each side with its team, the venue name and the league date and time', () => {
    expectTypeOf<GameResponse['home']>().toEqualTypeOf<{ readonly entryId: string; readonly team: TeamEntryTeam }>();
    expectTypeOf<GameResponse['away']>().toEqualTypeOf<GameResponse['home']>();
    expectTypeOf<GameResponse['venue']>().toEqualTypeOf<{ readonly id: string; readonly name: string }>();
    expectTypeOf<GameResponse['startDate']>().toEqualTypeOf<string>();
    expectTypeOf<GameResponse['startTime']>().toEqualTypeOf<string>();
    expectTypeOf<GameResponse['revision']>().toEqualTypeOf<number>();
  });

  it('lists umpires as plain ids, without positions', () => {
    expectTypeOf<GameResponse['umpires']>().toEqualTypeOf<readonly string[]>();
  });

  it('filters the list by status only', () => {
    expectTypeOf<ListGamesQuery>().toEqualTypeOf<{ readonly status?: GameStatus }>();
  });
});
