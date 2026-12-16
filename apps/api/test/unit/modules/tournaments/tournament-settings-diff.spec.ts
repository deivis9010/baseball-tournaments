import { DEFAULT_TOURNAMENT_SETTINGS, type TournamentSettings } from '@baseball-tournaments/contracts/baseball';
import { describe, expect, it } from '@jest/globals';
import {
  diffSettings,
  noSettingChanges,
  SETTINGS_KEYS,
} from '../../../../src/modules/tournaments/tournament-settings-diff';

const CURRENT: TournamentSettings = {
  ...DEFAULT_TOURNAMENT_SETTINGS,
  rainMinInnings: 6,
  gameTiebreak: { method: 'extraInningsThenCoin', maxExtraInnings: 2 },
  standingsTiebreakers: ['headToHead', 'runDifferential'],
};

describe('diffSettings', () => {
  it('returns one change with the previous and the new value', () => {
    const changes = diffSettings(CURRENT, { minAppearances: 4 });

    expect(changes).toEqual([{ field: 'minAppearances', from: 5, to: 4 }]);
  });

  it('returns several changes in settings order and leaves out the settings equal to the current ones', () => {
    const changes = diffSettings(CURRENT, {
      standingsTiebreakers: ['runDifferential'],
      forfeitRuns: 9,
      oneCategoryPerSeason: true,
      transfersPerPlayer: 1,
    });

    expect(changes).toEqual([
      { field: 'oneCategoryPerSeason', from: false, to: true },
      { field: 'transfersPerPlayer', from: 0, to: 1 },
      { field: 'standingsTiebreakers', from: ['headToHead', 'runDifferential'], to: ['runDifferential'] },
    ]);
  });

  it('compares nested objects deeply, ignoring the key order', () => {
    const changes = diffSettings(CURRENT, {
      rosterDeadline: { time: '23:59', days: 2 },
      gameTiebreak: { maxExtraInnings: 2, method: 'extraInningsThenCoin' },
    });

    expect(changes).toEqual([]);
  });

  it('records a whole nested object, removing an absent optional key', () => {
    const changes = diffSettings(CURRENT, {
      rosterDeadline: { days: 1, time: '20:00' },
      gameTiebreak: { method: 'extraInnings' },
    });

    expect(changes).toEqual([
      { field: 'rosterDeadline', from: { days: 2, time: '23:59' }, to: { days: 1, time: '20:00' } },
      {
        field: 'gameTiebreak',
        from: { method: 'extraInningsThenCoin', maxExtraInnings: 2 },
        to: { method: 'extraInnings' },
      },
    ]);
  });

  it('treats a nested key set to undefined as absent', () => {
    const changes = diffSettings(DEFAULT_TOURNAMENT_SETTINGS, {
      gameTiebreak: { method: 'extraInningsThenCoin', maxExtraInnings: undefined },
    });

    expect(changes).toEqual([]);
  });

  it('counts the order of the standings tie-breakers', () => {
    const changes = diffSettings(CURRENT, { standingsTiebreakers: ['runDifferential', 'headToHead'] });

    expect(changes).toEqual([
      {
        field: 'standingsTiebreakers',
        from: ['headToHead', 'runDifferential'],
        to: ['runDifferential', 'headToHead'],
      },
    ]);
  });

  it('records a removal as null and a first value with from null', () => {
    const changes = diffSettings(CURRENT, { rainMinInnings: null, innings: 7 });

    expect(changes).toEqual([
      { field: 'rainMinInnings', from: 6, to: null },
      { field: 'innings', from: null, to: 7 },
    ]);
  });

  it('records nothing when removing a setting that is already absent', () => {
    expect(diffSettings(DEFAULT_TOURNAMENT_SETTINGS, { innings: null })).toEqual([]);
  });

  it('returns nothing when nothing changes or nothing is sent', () => {
    expect(diffSettings(CURRENT, { minAppearances: 5, forfeitCredit: true })).toEqual([]);
    expect(diffSettings(CURRENT, {})).toEqual([]);
  });
});

describe('SETTINGS_KEYS', () => {
  it('lists every setting', () => {
    const full: TournamentSettings = { ...CURRENT, rainMinInnings: 6, innings: 7 };

    expect([...SETTINGS_KEYS].sort()).toEqual(Object.keys(full).sort());
  });
});

describe('noSettingChanges', () => {
  it('is a 400 VALIDATION_FAILED with atLeastOneField on every setting under changes', () => {
    const error = noSettingChanges();

    expect(error).toMatchObject({ code: 'VALIDATION_FAILED', status: 400 });
    expect(error.details).toEqual({
      fields: SETTINGS_KEYS.map((key) => ({ field: `changes.${key}`, constraints: ['atLeastOneField'] })),
    });
  });
});
