import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import {
  checkGameForm,
  gameConflictOf,
  type GameFormValues,
  gameProblemsOf,
  toCreateGameRequest,
} from '../../../src/features/games/game-form';
import { groupGamesByDate } from '../../../src/features/games/game-labels';
import { buildGame } from '../../builders/game-response';

const RANGE = { startsOn: '2027-03-01', endsOn: '2027-07-31' };

function values(overrides: Partial<GameFormValues> = {}): GameFormValues {
  return {
    homeEntryId: 'entry-1',
    awayEntryId: 'entry-2',
    startDate: '2027-03-07',
    startTime: '10:00',
    venueId: 'venue-1',
    ...overrides,
  };
}

describe('game form', () => {
  it('finds no problem in a complete game within the tournament', () => {
    expect(checkGameForm(values(), RANGE)).toEqual({});
  });

  it('asks for every empty field', () => {
    const problems = checkGameForm(
      values({ homeEntryId: '', awayEntryId: '', startDate: '', startTime: '', venueId: '' }),
      RANGE,
    );

    expect(problems).toEqual({
      homeEntryId: 'required',
      awayEntryId: 'required',
      startDate: 'required',
      startTime: 'required',
      venueId: 'required',
    });
  });

  it('rejects the same team on both sides', () => {
    expect(checkGameForm(values({ awayEntryId: 'entry-1' }), RANGE)).toEqual({ awayEntryId: 'teamsSame' });
  });

  it('rejects a date that does not exist and a date outside the tournament', () => {
    expect(checkGameForm(values({ startDate: '2027-02-30' }), RANGE)).toEqual({ startDate: 'invalid' });
    expect(checkGameForm(values({ startDate: '2027-08-01' }), RANGE)).toEqual({ startDate: 'outside' });
    expect(checkGameForm(values({ startDate: '2027-02-28' }), RANGE)).toEqual({ startDate: 'outside' });
  });

  it('accepts the first and the last day of the tournament', () => {
    expect(checkGameForm(values({ startDate: '2027-03-01' }), RANGE)).toEqual({});
    expect(checkGameForm(values({ startDate: '2027-07-31' }), RANGE)).toEqual({});
  });

  it('rejects a time that is not HH:mm', () => {
    expect(checkGameForm(values({ startTime: '25:00' }), RANGE)).toEqual({ startTime: 'invalid' });
  });

  it('sends the values as the body', () => {
    expect(toCreateGameRequest(values())).toEqual(values());
  });

  it('maps the fields of a VALIDATION_FAILED to their problems', () => {
    const error = new ApiError({
      status: 400,
      code: 'VALIDATION_FAILED',
      details: { fields: [{ field: 'startDate', constraints: ['isCalendarDate'] }] },
    });

    expect(gameProblemsOf(error)).toEqual({ startDate: 'invalid' });
  });

  it('leaves any other error to the general alert', () => {
    const outside = new ApiError({ status: 400, code: 'GAME_DATE_OUTSIDE_TOURNAMENT' });
    const unknownField = new ApiError({
      status: 400,
      code: 'VALIDATION_FAILED',
      details: { fields: [{ field: 'umpires', constraints: ['whitelistValidation'] }] },
    });

    expect(gameProblemsOf(outside)).toBeUndefined();
    expect(gameProblemsOf(unknownField)).toBeUndefined();
    expect(gameProblemsOf(new Error('fake'))).toBeUndefined();
  });
});

describe('gameConflictOf', () => {
  const GAME_ID = '665f1c2a9b1e8a00dddd0001';
  const TOURNAMENT_ID = '665f1c2a9b1e8a00cccc0002';

  it.each(['GAME_TEAM_BUSY', 'GAME_VENUE_BUSY'])('reads the clashing game of %s', (code) => {
    const error = new ApiError({ status: 409, code, details: { gameId: GAME_ID, tournamentId: TOURNAMENT_ID } });

    expect(gameConflictOf(error)).toEqual({ gameId: GAME_ID, tournamentId: TOURNAMENT_ID });
  });

  it.each([
    ['no details', undefined],
    ['no tournament', { gameId: GAME_ID }],
    ['an id that is not an ObjectId', { gameId: '../../admin', tournamentId: TOURNAMENT_ID }],
    ['an id that is not a string', { gameId: 42, tournamentId: TOURNAMENT_ID }],
    ['an uppercase id', { gameId: GAME_ID.toUpperCase(), tournamentId: TOURNAMENT_ID }],
  ])('gives nothing for a busy error with %s', (_case, details) => {
    const error = new ApiError({ status: 409, code: 'GAME_VENUE_BUSY', details });

    expect(gameConflictOf(error)).toBeUndefined();
  });

  it('gives nothing for another code with the same details, or a thrown value that is not an ApiError', () => {
    const details = { gameId: GAME_ID, tournamentId: TOURNAMENT_ID };

    expect(gameConflictOf(new ApiError({ status: 409, code: 'VENUE_INACTIVE', details }))).toBeUndefined();
    expect(gameConflictOf(details)).toBeUndefined();
  });
});

describe('groupGamesByDate', () => {
  it('groups the games by league date, days and games in start order', () => {
    const late = buildGame({ id: 'late', startDate: '2027-03-14', startTime: '09:00' });
    const second = buildGame({ id: 'second', startTime: '12:00' });
    const first = buildGame({ id: 'first', startTime: '08:30' });

    const days = groupGamesByDate([late, second, first]);

    expect(days.map(({ date, games }) => [date, games.map(({ id }) => id)])).toEqual([
      ['2027-03-07', ['first', 'second']],
      ['2027-03-14', ['late']],
    ]);
  });
});
