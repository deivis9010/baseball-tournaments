import { describe, expect, it } from 'vitest';

import { ApiError } from '../../../src/core/http/api-error';
import {
  checkGameForm,
  gameConflictOf,
  type GameFormValues,
  gameFormValuesOf,
  gameProblemsOf,
  gameScorerChanged,
  gameUmpiresChanged,
  toCreateGameRequest,
  toggleUmpire,
  toUpdateGameRequest,
} from '../../../src/features/games/game-form';
import { groupGamesByDate } from '../../../src/features/games/game-labels';
import { buildGame } from '../../builders/game-response';

const SCORER = { userId: '665f1c2a9b1e8a00cccc0001', displayName: 'Fake Scorer Uno', email: 'scorer.uno@example.test' };

const RANGE = { startsOn: '2027-03-01', endsOn: '2027-07-31' };

function values(overrides: Partial<GameFormValues> = {}): GameFormValues {
  return {
    homeEntryId: 'entry-1',
    awayEntryId: 'entry-2',
    startDate: '2027-03-07',
    startTime: '10:00',
    venueId: 'venue-1',
    umpireIds: [],
    scorerId: '',
    reason: '',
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

  it('sends the values as the body, without the reason of an edit', () => {
    expect(toCreateGameRequest(values({ reason: 'Fake reason' }))).toEqual({
      homeEntryId: 'entry-1',
      awayEntryId: 'entry-2',
      startDate: '2027-03-07',
      startTime: '10:00',
      venueId: 'venue-1',
    });
  });

  it('sends the chosen scorer, and no scorer field when none was chosen', () => {
    expect(toCreateGameRequest(values({ scorerId: SCORER.userId }))).toMatchObject({ scorerId: SCORER.userId });
    expect(toCreateGameRequest(values())).not.toHaveProperty('scorerId');
  });

  it('reads a GAME_REASON_REQUIRED of the API as a problem of the reason', () => {
    expect(gameProblemsOf(new ApiError({ status: 400, code: 'GAME_REASON_REQUIRED' }))).toEqual({ reason: 'required' });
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

describe('game edit form', () => {
  const GAME = buildGame({ revision: 4 });

  it('opens with the values of the game and an empty reason', () => {
    expect(gameFormValuesOf(GAME)).toEqual({
      homeEntryId: GAME.home.entryId,
      awayEntryId: GAME.away.entryId,
      startDate: '2027-03-07',
      startTime: '10:00',
      venueId: GAME.venue.id,
      umpireIds: [],
      scorerId: '',
      reason: '',
    });
  });

  it('opens with the ids of the umpires of the game, in their order', () => {
    const game = buildGame({
      umpires: [
        { id: 'umpire-2', name: 'Fake Umpire Dos' },
        { id: 'umpire-1', name: 'Fake Umpire Uno' },
      ],
    });

    expect(gameFormValuesOf(game).umpireIds).toEqual(['umpire-2', 'umpire-1']);
  });

  it('sends only the umpires, without a reason, when only the umpires change', () => {
    const values = { ...gameFormValuesOf(GAME), umpireIds: ['umpire-1'] };

    expect(checkGameForm(values, RANGE, GAME)).toEqual({});
    expect(toUpdateGameRequest(GAME, values)).toEqual({ revision: 4, umpireIds: ['umpire-1'] });
  });

  it('sends the umpires and the reason when the start changes too', () => {
    const body = toUpdateGameRequest(GAME, {
      ...gameFormValuesOf(GAME),
      startTime: '12:00',
      umpireIds: ['umpire-1'],
      reason: 'Fake reason',
    });

    expect(body).toEqual({
      revision: 4,
      startDate: '2027-03-07',
      startTime: '12:00',
      umpireIds: ['umpire-1'],
      reason: 'Fake reason',
    });
  });

  it('counts the same umpires in another order as no change', () => {
    const game = buildGame({
      umpires: [
        { id: 'umpire-1', name: 'Fake Umpire Uno' },
        { id: 'umpire-2', name: 'Fake Umpire Dos' },
      ],
    });
    const values = { ...gameFormValuesOf(game), umpireIds: ['umpire-2', 'umpire-1'] };

    expect(gameUmpiresChanged(game, values)).toBe(false);
    expect(toUpdateGameRequest(game, values)).toBeUndefined();
  });

  it('asks for a reason once the time changes, and not while nothing changes', () => {
    const unchanged = gameFormValuesOf(GAME);

    expect(checkGameForm(unchanged, RANGE, GAME)).toEqual({});
    expect(checkGameForm({ ...unchanged, startTime: '12:00' }, RANGE, GAME)).toEqual({ reason: 'required' });
    expect(checkGameForm({ ...unchanged, startTime: '12:00', reason: '   ' }, RANGE, GAME)).toEqual({
      reason: 'required',
    });
    expect(checkGameForm({ ...unchanged, startTime: '12:00', reason: 'Fake reason' }, RANGE, GAME)).toEqual({});
  });

  it.each([
    ['the date', { startDate: '2027-03-08' }],
    ['the venue', { venueId: 'venue-other' }],
    ['the home team', { homeEntryId: 'entry-3' }],
    ['the away team', { awayEntryId: 'entry-3' }],
  ])('asks for a reason when only %s changes', (_case, change) => {
    const values = { ...gameFormValuesOf(GAME), ...change };

    const problems = checkGameForm(values, RANGE, GAME);

    expect(problems).toEqual({ reason: 'required' });
  });

  it('never asks the new game form for a reason', () => {
    const values = { ...gameFormValuesOf(GAME), startTime: '12:00' };

    const problems = checkGameForm(values, RANGE);

    expect(problems).toEqual({});
  });

  it('rejects a reason longer than 300 characters, counted after trimming', () => {
    const unchanged = gameFormValuesOf(GAME);

    expect(checkGameForm({ ...unchanged, reason: ` ${'x'.repeat(300)} ` }, RANGE, GAME)).toEqual({});
    expect(checkGameForm({ ...unchanged, reason: 'x'.repeat(301) }, RANGE, GAME)).toEqual({ reason: 'tooLong' });
  });

  it('sends the revision, only the fields that change and the trimmed reason', () => {
    const body = toUpdateGameRequest(GAME, {
      ...gameFormValuesOf(GAME),
      awayEntryId: 'entry-3',
      reason: ' Fake reason: field maintenance ',
    });

    expect(body).toEqual({ revision: 4, awayEntryId: 'entry-3', reason: 'Fake reason: field maintenance' });
  });

  it('sends the date and the time together when only the time changes', () => {
    const body = toUpdateGameRequest(GAME, { ...gameFormValuesOf(GAME), startTime: '12:00', reason: 'Fake reason' });

    expect(body).toEqual({ revision: 4, startDate: '2027-03-07', startTime: '12:00', reason: 'Fake reason' });
  });

  it('opens with the scorer of the game', () => {
    expect(gameFormValuesOf(buildGame({ scorer: SCORER })).scorerId).toBe(SCORER.userId);
  });

  it('sends only the new scorer, without a reason, when only the scorer changes', () => {
    const values = { ...gameFormValuesOf(GAME), scorerId: SCORER.userId };

    expect(checkGameForm(values, RANGE, GAME)).toEqual({});
    expect(toUpdateGameRequest(GAME, values)).toEqual({ revision: 4, scorerId: SCORER.userId });
  });

  it('sends a null scorer to remove it', () => {
    const game = buildGame({ revision: 4, scorer: SCORER });

    const body = toUpdateGameRequest(game, { ...gameFormValuesOf(game), scorerId: '' });

    expect(body).toEqual({ revision: 4, scorerId: null });
  });

  it('has nothing to send when the scorer stays the same', () => {
    const game = buildGame({ scorer: SCORER });

    expect(gameScorerChanged(game, gameFormValuesOf(game))).toBe(false);
    expect(toUpdateGameRequest(game, gameFormValuesOf(game))).toBeUndefined();
  });

  it('has nothing to send when only the reason was typed', () => {
    expect(toUpdateGameRequest(GAME, { ...gameFormValuesOf(GAME), reason: 'Fake reason' })).toBeUndefined();
  });
});

describe('toggleUmpire', () => {
  it('adds a checked umpire at the end and removes an unchecked one', () => {
    expect(toggleUmpire(['umpire-1'], 'umpire-2', true)).toEqual(['umpire-1', 'umpire-2']);
    expect(toggleUmpire(['umpire-1', 'umpire-2'], 'umpire-1', false)).toEqual(['umpire-2']);
  });

  it('never adds an umpire twice or a fifth one', () => {
    const four = ['umpire-1', 'umpire-2', 'umpire-3', 'umpire-4'];

    expect(toggleUmpire(['umpire-1'], 'umpire-1', true)).toEqual(['umpire-1']);
    expect(toggleUmpire(four, 'umpire-5', true)).toEqual(four);
  });
});

describe('gameConflictOf', () => {
  const GAME_ID = '665f1c2a9b1e8a00dddd0001';
  const TOURNAMENT_ID = '665f1c2a9b1e8a00cccc0002';

  it.each(['GAME_TEAM_BUSY', 'GAME_VENUE_BUSY', 'GAME_UMPIRE_BUSY'])('reads the clashing game of %s', (code) => {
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
