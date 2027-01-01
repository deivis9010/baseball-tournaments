import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  GAME_CHANGE_FIELDS,
  GAME_LIMITS,
  GAME_MIN_GAP_MINUTES,
  GAME_RESULT_STATUSES,
  GAME_STATUSES,
  gameScoreLabel,
  isGameResultLocked,
  isValidGameUmpireList,
  type ChangeGameStatusRequest,
  type CreateGameRequest,
  type GameChange,
  type GameChangeField,
  type GameConflictDetails,
  type GameResponse,
  type GameStatus,
  type GameUmpire,
  type GameUmpireConflictDetails,
  type ListGamesQuery,
  type ScorerResponse,
  type TeamEntryTeam,
  type UpdateGameRequest,
} from '../../src/baseball/index.js';

describe('GAME_STATUSES', () => {
  it('has the scheduling statuses, then the result statuses', () => {
    expect(Object.values(GAME_STATUSES)).toEqual([
      'scheduled',
      'postponed',
      'cancelled',
      'submitted',
      'returned',
      'published',
    ]);
    expectTypeOf<GameStatus>().toEqualTypeOf<
      'scheduled' | 'postponed' | 'cancelled' | 'submitted' | 'returned' | 'published'
    >();
  });
});

describe('isGameResultLocked', () => {
  it('locks the submitted, returned and published games', () => {
    expect(GAME_RESULT_STATUSES).toEqual(['submitted', 'returned', 'published']);
    for (const status of GAME_RESULT_STATUSES) expect(isGameResultLocked(status)).toBe(true);
  });

  it('leaves the scheduling statuses unlocked (a cancelled game has its own code)', () => {
    for (const status of ['scheduled', 'postponed', 'cancelled'] as const) {
      expect(isGameResultLocked(status)).toBe(false);
    }
  });
});

describe('GAME_LIMITS', () => {
  it('limits the reason of a change to 1-300 characters and a game to four umpires', () => {
    expect(GAME_LIMITS).toEqual({ reason: { minLength: 1, maxLength: 300 }, umpires: { maxItems: 4 } });
  });
});

describe('isValidGameUmpireList', () => {
  const ids = [
    '665f1c2e8a1b2c3d4e5f6a01',
    '665f1c2e8a1b2c3d4e5f6a02',
    '665f1c2e8a1b2c3d4e5f6a03',
    '665f1c2e8a1b2c3d4e5f6a04',
  ];

  it('accepts no umpires', () => {
    expect(isValidGameUmpireList([])).toBe(true);
  });

  it('accepts up to four distinct umpires', () => {
    expect(isValidGameUmpireList(ids)).toBe(true);
  });

  it('rejects a fifth umpire', () => {
    expect(isValidGameUmpireList([...ids, '665f1c2e8a1b2c3d4e5f6a05'])).toBe(false);
  });

  it('rejects the same umpire twice, whatever the case of the id', () => {
    expect(isValidGameUmpireList(['665f1c2e8a1b2c3d4e5f6a0a', '665F1C2E8A1B2C3D4E5F6A0A'])).toBe(false);
  });
});

describe('GAME_MIN_GAP_MINUTES', () => {
  it('keeps two games of a team or a venue two hours apart', () => {
    expect(GAME_MIN_GAP_MINUTES).toBe(120);
  });
});

describe('GAME_CHANGE_FIELDS', () => {
  it('names the start, the venue, both sides, the status and the result as the fields the history keeps', () => {
    expect(Object.values(GAME_CHANGE_FIELDS)).toEqual([
      'startsAt',
      'venueId',
      'homeEntryId',
      'awayEntryId',
      'status',
      'result',
    ]);
    expectTypeOf<GameChangeField>().toEqualTypeOf<
      'startsAt' | 'venueId' | 'homeEntryId' | 'awayEntryId' | 'status' | 'result'
    >();
  });
});

describe('gameScoreLabel', () => {
  it('writes the home runs, a hyphen and the away runs', () => {
    expect(gameScoreLabel({ homeRuns: 5, awayRuns: 3 })).toBe('5-3');
    expect(gameScoreLabel({ homeRuns: 0, awayRuns: 12 })).toBe('0-12');
  });
});

describe('game shapes', () => {
  it('names the clashing game and its tournament in the details of a busy conflict', () => {
    expectTypeOf<GameConflictDetails['gameId']>().toEqualTypeOf<string>();
    expectTypeOf<GameConflictDetails['tournamentId']>().toEqualTypeOf<string>();
  });

  it('also names the busy umpire in the details of an umpire conflict', () => {
    expectTypeOf<GameUmpireConflictDetails['gameId']>().toEqualTypeOf<string>();
    expectTypeOf<GameUmpireConflictDetails['tournamentId']>().toEqualTypeOf<string>();
    expectTypeOf<GameUmpireConflictDetails['umpireId']>().toEqualTypeOf<string>();
    expectTypeOf<GameUmpireConflictDetails>().toExtend<GameConflictDetails>();
  });

  it('schedules a game with two entries, a league date and time and a venue', () => {
    expectTypeOf<CreateGameRequest>().toEqualTypeOf<{
      readonly homeEntryId: string;
      readonly awayEntryId: string;
      readonly startDate: string;
      readonly startTime: string;
      readonly venueId: string;
      readonly umpireIds?: readonly string[];
      readonly scorerId?: string | null;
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

  it('returns the scorer with its account, optional (only the board receives it)', () => {
    expectTypeOf<GameResponse['scorer']>().toEqualTypeOf<ScorerResponse | undefined>();
    expectTypeOf<ScorerResponse>().toEqualTypeOf<{
      readonly userId: string;
      readonly displayName?: string;
      readonly email: string;
    }>();
  });

  it('lists umpires with their names, without positions', () => {
    expectTypeOf<GameResponse['umpires']>().toEqualTypeOf<readonly GameUmpire[]>();
    expectTypeOf<GameUmpire>().toEqualTypeOf<{ readonly id: string; readonly name: string }>();
  });

  it('edits a game from the revision it read, every field optional', () => {
    expectTypeOf<UpdateGameRequest>().toEqualTypeOf<{
      readonly revision: number;
      readonly startDate?: string;
      readonly startTime?: string;
      readonly venueId?: string;
      readonly homeEntryId?: string;
      readonly awayEntryId?: string;
      readonly umpireIds?: readonly string[];
      readonly scorerId?: string | null;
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
