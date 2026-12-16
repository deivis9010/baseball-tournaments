import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  DEFAULT_TOURNAMENT_SETTINGS,
  GAME_TIEBREAK_METHODS,
  SETTINGS_CHANGE_REASON_MAX_LENGTH,
  SETTINGS_LIMITS,
  type GameTiebreakMethod,
  type JsonValue,
  type SettingsChange,
  type TournamentSettings,
  type TournamentSettingsChanges,
  type UpdateTournamentSettingsRequest,
} from '../../src/baseball/index.js';

function isInRange(value: number, range: { readonly min: number; readonly max: number }): boolean {
  return Number.isInteger(value) && value >= range.min && value <= range.max;
}

describe('GAME_TIEBREAK_METHODS', () => {
  it('has the three methods', () => {
    expect(GAME_TIEBREAK_METHODS).toEqual({
      EXTRA_INNINGS: 'extraInnings',
      COIN_TOSS: 'coinToss',
      EXTRA_INNINGS_THEN_COIN: 'extraInningsThenCoin',
    });
    expectTypeOf<GameTiebreakMethod>().toEqualTypeOf<'extraInnings' | 'coinToss' | 'extraInningsThenCoin'>();
  });
});

describe('DEFAULT_TOURNAMENT_SETTINGS', () => {
  it('has the agreed initial values', () => {
    expect(DEFAULT_TOURNAMENT_SETTINGS).toEqual({
      minAppearances: 5,
      oneCategoryPerSeason: false,
      rosterDeadline: { days: 2, time: '23:59' },
      transfersPerPlayer: 0,
      forfeitRuns: 9,
      forfeitCredit: true,
      gameTiebreak: { method: 'extraInningsThenCoin' },
      standingsTiebreakers: [],
    });
  });

  it('leaves the settings the league has not decided unset', () => {
    expect(DEFAULT_TOURNAMENT_SETTINGS).not.toHaveProperty('rainMinInnings');
    expect(DEFAULT_TOURNAMENT_SETTINGS).not.toHaveProperty('innings');
  });

  it('stays inside SETTINGS_LIMITS', () => {
    const defaults = DEFAULT_TOURNAMENT_SETTINGS;

    expect(isInRange(defaults.minAppearances, SETTINGS_LIMITS.minAppearances)).toBe(true);
    expect(isInRange(defaults.rosterDeadline.days, SETTINGS_LIMITS.rosterDeadlineDays)).toBe(true);
    expect(defaults.rosterDeadline.time).toMatch(SETTINGS_LIMITS.rosterDeadlineTime);
    expect(isInRange(defaults.transfersPerPlayer, SETTINGS_LIMITS.transfersPerPlayer)).toBe(true);
    expect(isInRange(defaults.forfeitRuns, SETTINGS_LIMITS.forfeitRuns)).toBe(true);
    expect(defaults.standingsTiebreakers.length).toBeLessThanOrEqual(SETTINGS_LIMITS.standingsTiebreakers.maxItems);
  });

  it('is a valid TournamentSettings', () => {
    expectTypeOf(DEFAULT_TOURNAMENT_SETTINGS).toExtend<TournamentSettings>();
  });
});

describe('SETTINGS_LIMITS', () => {
  it('allows forfeits of 1 to 11 runs', () => {
    expect(SETTINGS_LIMITS.forfeitRuns).toEqual({ min: 1, max: 11 });
  });

  it('has min below or equal to max in every range', () => {
    const ranges = [
      SETTINGS_LIMITS.minAppearances,
      SETTINGS_LIMITS.rosterDeadlineDays,
      SETTINGS_LIMITS.transfersPerPlayer,
      SETTINGS_LIMITS.forfeitRuns,
      SETTINGS_LIMITS.rainMinInnings,
      SETTINGS_LIMITS.innings,
      SETTINGS_LIMITS.maxExtraInnings,
    ];

    for (const range of ranges) {
      expect(range.min).toBeLessThanOrEqual(range.max);
    }
  });

  it.each(['00:00', '09:30', '23:59'])('accepts the time %s', (time) => {
    expect(SETTINGS_LIMITS.rosterDeadlineTime.test(time)).toBe(true);
  });

  it.each(['24:00', '9:30', '23:60', '23:59:00', ''])('rejects the time "%s"', (time) => {
    expect(SETTINGS_LIMITS.rosterDeadlineTime.test(time)).toBe(false);
  });
});

describe('settings changes', () => {
  it('limits the reason to 500 characters', () => {
    expect(SETTINGS_CHANGE_REASON_MAX_LENGTH).toBe(500);
  });

  it('types a change by setting name with JSON-safe values', () => {
    expectTypeOf<SettingsChange['field']>().toEqualTypeOf<keyof TournamentSettings>();
    expectTypeOf<SettingsChange['from']>().toEqualTypeOf<JsonValue>();
    expectTypeOf<{ days: number; time: string }>().toExtend<JsonValue>();
    expectTypeOf<Date>().not.toExtend<JsonValue>();
    expectTypeOf<undefined>().not.toExtend<JsonValue>();
  });

  it('types a settings update as some settings plus a reason', () => {
    expectTypeOf<UpdateTournamentSettingsRequest['changes']>().toEqualTypeOf<TournamentSettingsChanges>();
    expectTypeOf<UpdateTournamentSettingsRequest['reason']>().toEqualTypeOf<string>();
    expectTypeOf<Partial<TournamentSettings>>().toExtend<TournamentSettingsChanges>();
  });

  it('accepts null only to remove the optional settings', () => {
    expectTypeOf<{ rainMinInnings: null; innings: null }>().toExtend<TournamentSettingsChanges>();
    expectTypeOf<{ minAppearances: null }>().not.toExtend<TournamentSettingsChanges>();
    expectTypeOf<{ gameTiebreak: null }>().not.toExtend<TournamentSettingsChanges>();
  });
});
