import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  GAME_CHANGE_FIELDS,
  GAME_LIMITS,
  GAME_MIN_GAP_MINUTES,
  GAME_STATUSES,
  type ChangeGameStatusRequest,
  type CreateGameRequest,
  type GameChange,
  type GameChangeField,
  type GameConflictDetails,
  type GameResponse,
  type GameStatus,
  type ListGamesQuery,
  type TeamEntryTeam,
  type UpdateGameRequest,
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

describe('GAME_CHANGE_FIELDS', () => {
  it('names the start, the venue and both sides as the fields a change keeps in the history', () => {
    expect(Object.values(GAME_CHANGE_FIELDS)).toEqual(['startsAt', 'venueId', 'homeEntryId', 'awayEntryId', 'status']);
    expectTypeOf<GameChangeField>().toEqualTypeOf<'startsAt' | 'venueId' | 'homeEntryId' | 'awayEntryId' | 'status'>();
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

  it('edits a game from the revision it read, every field optional', () => {
    expectTypeOf<UpdateGameRequest>().toEqualTypeOf<{
      readonly revision: number;
      readonly startDate?: string;
      readonly startTime?: string;
      readonly venueId?: string;
      readonly homeEntryId?: string;
      readonly awayEntryId?: string;
      readonly reason?: string;
    }>();
  });

  it('changes the status from the revision it read, with a reason and, to reschedule, a new start', () => {
    expectTypeOf<ChangeGameStatusRequest>().toEqualTypeOf<{
      readonly revision: number;
      readonly status: GameStatus;
      readonly reason: string;
      readonly startDate?: string;
      readonly startTime?: string;
      readonly venueId?: string;
    }>();
  });

  it('returns the history without who made each change', () => {
    expectTypeOf<GameResponse['changeHistory']>().toEqualTypeOf<readonly GameChange[]>();
    expectTypeOf<GameChange>().toEqualTypeOf<{
      readonly at: string;
      readonly field: GameChangeField;
      readonly from: string;
      readonly to: string;
      readonly reason: string;
    }>();
  });

  it('filters the list by status only', () => {
    expectTypeOf<ListGamesQuery>().toEqualTypeOf<{ readonly status?: GameStatus }>();
  });
});
