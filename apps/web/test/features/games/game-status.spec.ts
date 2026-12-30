import { describe, expect, it } from 'vitest';

import {
  checkStatusChange,
  statusTargetsOf,
  statusValuesOf,
  toChangeGameStatusRequest,
} from '../../../src/features/games/game-status';
import { buildGame } from '../../builders/game-response';

const RANGE = { startsOn: '2027-03-01', endsOn: '2027-07-31' };
const GAME = buildGame({ revision: 3 });

describe('statusTargetsOf', () => {
  it('offers postpone and cancel for a scheduled game, reschedule and cancel for a postponed one, nothing once cancelled', () => {
    expect(statusTargetsOf({ status: 'scheduled' })).toEqual(['postponed', 'cancelled']);
    expect(statusTargetsOf({ status: 'postponed' })).toEqual(['scheduled', 'cancelled']);
    expect(statusTargetsOf({ status: 'cancelled' })).toEqual([]);
  });

  it('offers no change for a game whose result is in review, and never a result status', () => {
    for (const status of ['submitted', 'returned', 'published'] as const) {
      expect(statusTargetsOf({ status })).toEqual([]);
    }
    for (const status of ['scheduled', 'postponed'] as const) {
      expect(statusTargetsOf({ status })).not.toEqual(
        expect.arrayContaining([expect.stringMatching(/^(submitted|returned|published)$/)]),
      );
    }
  });
});

describe('checkStatusChange', () => {
  it('asks for a reason for every change, counting it after trimming', () => {
    const values = statusValuesOf(GAME);

    expect(checkStatusChange(values, 'postponed', RANGE)).toEqual({ reason: 'required' });
    expect(checkStatusChange({ ...values, reason: '   ' }, 'cancelled', RANGE)).toEqual({ reason: 'required' });
    expect(checkStatusChange({ ...values, reason: 'x'.repeat(301) }, 'cancelled', RANGE)).toEqual({
      reason: 'tooLong',
    });
    expect(checkStatusChange({ ...values, reason: 'Fake: lluvia' }, 'postponed', RANGE)).toEqual({});
  });

  it('asks a reschedule for a date within the tournament and a time', () => {
    const values = { ...statusValuesOf(GAME), reason: 'Fake reason' };

    expect(checkStatusChange(values, 'scheduled', RANGE)).toEqual({ startDate: 'required', startTime: 'required' });
    expect(checkStatusChange({ ...values, startDate: '2027-08-01', startTime: '10:00' }, 'scheduled', RANGE)).toEqual({
      startDate: 'outside',
    });
    expect(checkStatusChange({ ...values, startDate: '2027-03-14', startTime: '10:00' }, 'scheduled', RANGE)).toEqual(
      {},
    );
  });
});

describe('toChangeGameStatusRequest', () => {
  it('sends the revision, the target and the trimmed reason to postpone or cancel, never a start', () => {
    const values = { ...statusValuesOf(GAME), reason: ' Fake: lluvia ', startDate: '2027-03-14' };

    expect(toChangeGameStatusRequest(GAME, 'postponed', values)).toEqual({
      revision: 3,
      status: 'postponed',
      reason: 'Fake: lluvia',
    });
  });

  it('sends the new start of a reschedule, and the venue only when it changes', () => {
    const values = { ...statusValuesOf(GAME), reason: 'Fake reason', startDate: '2027-03-14', startTime: '10:00' };

    expect(toChangeGameStatusRequest(GAME, 'scheduled', values)).toEqual({
      revision: 3,
      status: 'scheduled',
      reason: 'Fake reason',
      startDate: '2027-03-14',
      startTime: '10:00',
    });
    expect(toChangeGameStatusRequest(GAME, 'scheduled', { ...values, venueId: 'venue-2' })).toMatchObject({
      venueId: 'venue-2',
    });
  });
});
