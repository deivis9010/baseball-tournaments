import type { SettingsChange } from '@baseball-tournaments/contracts/baseball';
import { describe, expect, it } from 'vitest';

import type { TranslateFunction } from '../../../src/core/i18n/types';
import { formatSettingValue, newestChangesFirst } from '../../../src/features/tournaments/tournament-settings-labels';

const t: TranslateFunction = (key, params) => (params === undefined ? key : `${key}:${JSON.stringify(params)}`);

function change(at: string, field: SettingsChange['field']): SettingsChange {
  return { at, actorId: '665f1c2a9b1e8a00dddd0001', field, from: null, to: 1, reason: 'Fake reason' };
}

describe('tournament settings labels', () => {
  it('writes booleans as yes or no and absent values as not set', () => {
    expect(formatSettingValue('forfeitCredit', true, t)).toBe('tournaments.settings.values.yes');
    expect(formatSettingValue('oneCategoryPerSeason', false, t)).toBe('tournaments.settings.values.no');
    expect(formatSettingValue('innings', null, t)).toBe('tournaments.settings.values.notSet');
    expect(formatSettingValue('rainMinInnings', undefined, t)).toBe('tournaments.settings.values.notSet');
    expect(formatSettingValue('innings', 7, t)).toBe('7');
  });

  it('writes the roster deadline in days after the game and the time', () => {
    expect(formatSettingValue('rosterDeadline', { days: 0, time: '20:00' }, t)).toBe(
      'tournaments.settings.values.sameDay:{"time":"20:00"}',
    );
    expect(formatSettingValue('rosterDeadline', { days: 1, time: '20:00' }, t)).toBe(
      'tournaments.settings.values.oneDay:{"time":"20:00"}',
    );
    expect(formatSettingValue('rosterDeadline', { days: 3, time: '20:00' }, t)).toBe(
      'tournaments.settings.values.days:{"days":3,"time":"20:00"}',
    );
  });

  it('writes the game tie-break with its cap', () => {
    expect(formatSettingValue('gameTiebreak', { method: 'coinToss' }, t)).toBe('tournaments.settings.methods.coinToss');
    expect(formatSettingValue('gameTiebreak', { method: 'extraInnings' }, t)).toBe(
      'tournaments.settings.values.tiebreakNoCap:{"method":"tournaments.settings.methods.extraInnings"}',
    );
    expect(formatSettingValue('gameTiebreak', { method: 'extraInnings', maxExtraInnings: 2 }, t)).toBe(
      'tournaments.settings.values.tiebreakCap:{"method":"tournaments.settings.methods.extraInnings","max":2}',
    );
  });

  it('writes the tie-breakers as a numbered list, empty as not decided', () => {
    expect(formatSettingValue('standingsTiebreakers', [], t)).toBe('tournaments.settings.values.notDecided');
    expect(formatSettingValue('standingsTiebreakers', ['a', 'b'], t)).toBe(
      'tournaments.settings.values.listItem:{"n":1,"item":"a"}; tournaments.settings.values.listItem:{"n":2,"item":"b"}',
    );
  });

  it.each([
    ['forfeitCredit', 'yes'],
    ['rosterDeadline', 3],
    ['rosterDeadline', { days: '3' }],
    ['gameTiebreak', { method: 'replay' }],
    ['gameTiebreak', 'coinToss'],
    ['standingsTiebreakers', [1]],
    ['standingsTiebreakers', 'a'],
    ['innings', '7'],
  ] as const)('writes the unexpected %s value %j as not recognized', (field, value) => {
    expect(formatSettingValue(field, value, t)).toBe('tournaments.settings.values.unknown');
  });

  it('lists the history newest first, keeping the order of a change saved together', () => {
    const history = [
      change('2027-03-01T10:00:00.000Z', 'minAppearances'),
      change('2027-04-01T10:00:00.000Z', 'rosterDeadline'),
      change('2027-04-01T10:00:00.000Z', 'forfeitRuns'),
      change('2027-02-01T10:00:00.000Z', 'innings'),
    ];

    expect(newestChangesFirst(history).map(({ field }) => field)).toEqual([
      'rosterDeadline',
      'forfeitRuns',
      'minAppearances',
      'innings',
    ]);
  });
});
