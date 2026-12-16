import { DEFAULT_TOURNAMENT_SETTINGS, type SettingsChange } from '@baseball-tournaments/contracts/baseball';
import { describe, expect, it } from 'vitest';

import {
  isJsonValue,
  isSettingsChange,
  isTournamentResponse,
  isTournamentSettings,
} from '../../../../src/features/tournaments/services/is-tournament-response';
import { buildTournament } from '../../../builders/tournament-response';

const CHANGE: SettingsChange = {
  at: '2027-03-02T10:00:00.000Z',
  actorId: '665f1c2a9b1e8a00dddd0001',
  field: 'innings',
  from: null,
  to: 7,
  reason: 'Fake reason',
};

describe('tournament guards', () => {
  it('accepts a tournament with the default settings and no history', () => {
    expect(isTournamentResponse(buildTournament())).toBe(true);
  });

  it('accepts a tournament with optional settings and a history', () => {
    const value = buildTournament({
      settings: {
        ...DEFAULT_TOURNAMENT_SETTINGS,
        innings: 7,
        rainMinInnings: 5,
        gameTiebreak: { method: 'extraInnings', maxExtraInnings: 3 },
        standingsTiebreakers: ['fake-rule'],
      },
      changeHistory: [CHANGE],
    });

    expect(isTournamentResponse(value)).toBe(true);
  });

  it.each([
    null,
    [],
    { ...buildTournament(), id: '' },
    { ...buildTournament(), sport: 'softball' },
    { ...buildTournament(), status: 'paused' },
    { ...buildTournament(), startsOn: 20270301 },
    { ...buildTournament(), slug: undefined },
    { ...buildTournament(), changeHistory: {} },
    { ...buildTournament(), changeHistory: [{ ...CHANGE, field: 'unknown' }] },
    { ...buildTournament(), settings: { ...DEFAULT_TOURNAMENT_SETTINGS, rosterDeadline: { days: '2' } } },
  ])('rejects the tournament %j', (value) => {
    expect(isTournamentResponse(value)).toBe(false);
  });

  it.each([
    null,
    { ...DEFAULT_TOURNAMENT_SETTINGS, gameTiebreak: { method: 'rockPaperScissors' } },
    { ...DEFAULT_TOURNAMENT_SETTINGS, innings: '7' },
    { ...DEFAULT_TOURNAMENT_SETTINGS, standingsTiebreakers: [1] },
    { ...DEFAULT_TOURNAMENT_SETTINGS, forfeitCredit: 'yes' },
  ])('rejects the settings %j', (value) => {
    expect(isTournamentSettings(value)).toBe(false);
  });

  it('rejects a change whose values are not JSON', () => {
    expect(isSettingsChange({ ...CHANGE, to: undefined })).toBe(false);
    expect(isSettingsChange({ ...CHANGE, reason: 3 })).toBe(false);
    expect(isSettingsChange('change')).toBe(false);
  });

  it('accepts nested JSON values and rejects what does not survive JSON', () => {
    expect(isJsonValue({ a: [1, 'b', true, null, { c: 2 }] })).toBe(true);
    expect(isJsonValue(Number.NaN)).toBe(false);
    expect(isJsonValue([undefined])).toBe(false);
    expect(isJsonValue(() => 1)).toBe(false);
  });
});
