import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  BASEBALL_ERROR_CODES,
  CATEGORY_ERROR_CODES,
  GAME_ERROR_CODES,
  PLAYER_ERROR_CODES,
  ROSTER_ERROR_CODES,
  SEASON_ERROR_CODES,
  TEAM_ENTRY_ERROR_CODES,
  TEAM_ERROR_CODES,
  TOURNAMENT_ERROR_CODES,
  UMPIRE_ERROR_CODES,
  VENUE_ERROR_CODES,
  type BaseballErrorCode,
} from '../../src/baseball/index.js';
import { ERROR_CODES, type ErrorCode } from '../../src/core/index.js';

const CODE_FORMAT = /^(?=.{1,64}$)[A-Z][A-Z0-9]*(_[A-Z0-9]+)*$/;

const GROUPS = [
  ['CATEGORY_', CATEGORY_ERROR_CODES],
  ['SEASON_', SEASON_ERROR_CODES],
  ['TOURNAMENT_', TOURNAMENT_ERROR_CODES],
  ['VENUE_', VENUE_ERROR_CODES],
  ['UMPIRE_', UMPIRE_ERROR_CODES],
  ['TEAM_', TEAM_ERROR_CODES],
  ['TEAM_ENTRY_', TEAM_ENTRY_ERROR_CODES],
  ['PLAYER_', PLAYER_ERROR_CODES],
  ['ROSTER_', ROSTER_ERROR_CODES],
  ['GAME_', GAME_ERROR_CODES],
] as const;

describe('BASEBALL_ERROR_CODES', () => {
  it('uses each key as its own value', () => {
    const entries = Object.entries(BASEBALL_ERROR_CODES);

    for (const [key, value] of entries) {
      expect(value).toBe(key);
    }
  });

  it('only has UPPER_SNAKE_CASE codes of at most 64 characters', () => {
    const values = Object.values(BASEBALL_ERROR_CODES);

    for (const value of values) {
      expect(value).toMatch(CODE_FORMAT);
    }
  });

  it('prefixes every code with its area', () => {
    for (const [prefix, group] of GROUPS) {
      for (const value of Object.values(group)) {
        expect(value.startsWith(prefix)).toBe(true);
      }
    }
  });

  it('combines every group without losing a code', () => {
    const groupCount = GROUPS.reduce((count, [, group]) => count + Object.keys(group).length, 0);

    const combinedCount = Object.keys(BASEBALL_ERROR_CODES).length;

    expect(combinedCount).toBe(groupCount);
    expect(combinedCount).toBe(71);
  });

  it('does not repeat a core code', () => {
    const coreValues: readonly string[] = Object.values(ERROR_CODES);

    const repeated = Object.values(BASEBALL_ERROR_CODES).filter((value) => coreValues.includes(value));

    expect(repeated).toEqual([]);
  });

  it('lists the game codes, with the lock of a game whose result is in review and the capture codes', () => {
    expect(Object.values(GAME_ERROR_CODES)).toEqual([
      'GAME_NOT_FOUND',
      'GAME_TEAMS_SAME',
      'GAME_DATE_OUTSIDE_TOURNAMENT',
      'GAME_REASON_REQUIRED',
      'GAME_UMPIRES_INVALID',
      'GAME_TEAM_BUSY',
      'GAME_VENUE_BUSY',
      'GAME_UMPIRE_BUSY',
      'GAME_REVISION_CONFLICT',
      'GAME_STATUS_TRANSITION_INVALID',
      'GAME_CANCELLED',
      'GAME_RESULT_LOCKED',
      'GAME_SCORER_INVALID',
      'GAME_NOT_CAPTURABLE',
      'GAME_NOT_STARTED',
      'GAME_REPORT_NOT_FOUND',
      'GAME_REPORT_REVISION_CONFLICT',
      'GAME_RESULT_TIED',
      'GAME_TIEBREAK_NOT_ALLOWED',
      'GAME_PARTICIPANTS_INVALID',
      'GAME_PARTICIPANT_INVALID',
      'GAME_CORRECTION_UNCHANGED',
    ]);
  });

  it('shares no code with the core codes at type level', () => {
    expectTypeOf<Extract<BaseballErrorCode, ErrorCode>>().toBeNever();
  });

  it('types BaseballErrorCode as the union of the code values', () => {
    expectTypeOf<BaseballErrorCode>().toEqualTypeOf<(typeof BASEBALL_ERROR_CODES)[keyof typeof BASEBALL_ERROR_CODES]>();
    expectTypeOf<'TOURNAMENT_END_TOO_LATE'>().toExtend<BaseballErrorCode>();
    expectTypeOf<'TOURNAMENT_END_TOO_SOON'>().not.toExtend<BaseballErrorCode>();
  });
});
