import { describe, expect, it } from '@jest/globals';
import {
  changesStart,
  changesTeams,
  changesVenue,
  diffGameSchedule,
  resultingSchedule,
  toGameChangeRecords,
} from '../../../../src/modules/games/game-changes';
import type { GameSchedule } from '../../../../src/modules/games/games.types';

const HOME = '665f1c2e8a1b2c3d4e5f6a01';
const AWAY = '665f1c2e8a1b2c3d4e5f6a02';
const THIRD = '665f1c2e8a1b2c3d4e5f6a03';
const VENUE = '665f1c2e8a1b2c3d4e5f6a04';
const OTHER_VENUE = '665f1c2e8a1b2c3d4e5f6a05';
const ACTOR = '665f1c2e8a1b2c3d4e5f6a06';

const CURRENT: GameSchedule = {
  startsAt: new Date('2027-03-07T16:00:00.000Z'),
  venueId: VENUE,
  homeEntryId: HOME,
  awayEntryId: AWAY,
};

describe('resultingSchedule', () => {
  it('keeps every stored field the edit does not send', () => {
    expect(resultingSchedule(CURRENT, {})).toEqual(CURRENT);
  });

  it('replaces only the fields the edit sends', () => {
    const startsAt = new Date('2027-03-07T18:00:00.000Z');

    const next = resultingSchedule(CURRENT, { startsAt, awayEntryId: THIRD });

    expect(next).toEqual({ ...CURRENT, startsAt, awayEntryId: THIRD });
  });
});

describe('diffGameSchedule', () => {
  it('finds no change when every field equals the stored one, the instant compared by time', () => {
    const same = { ...CURRENT, startsAt: new Date(CURRENT.startsAt.getTime()) };

    expect(diffGameSchedule(CURRENT, same)).toEqual([]);
  });

  it('keeps the start as ISO instants and the venue as ids', () => {
    const next = { ...CURRENT, startsAt: new Date('2027-03-07T18:00:00.000Z'), venueId: OTHER_VENUE };

    expect(diffGameSchedule(CURRENT, next)).toEqual([
      { field: 'startsAt', from: '2027-03-07T16:00:00.000Z', to: '2027-03-07T18:00:00.000Z' },
      { field: 'venueId', from: VENUE, to: OTHER_VENUE },
    ]);
  });

  it('lists start, venue, home and away in that order, whatever changes', () => {
    const next = {
      startsAt: new Date('2027-03-14T16:00:00.000Z'),
      venueId: OTHER_VENUE,
      homeEntryId: THIRD,
      awayEntryId: HOME,
    };

    expect(diffGameSchedule(CURRENT, next).map(({ field }) => field)).toEqual([
      'startsAt',
      'venueId',
      'homeEntryId',
      'awayEntryId',
    ]);
  });

  it('records both sides when home and away swap', () => {
    const next = { ...CURRENT, homeEntryId: AWAY, awayEntryId: HOME };

    expect(diffGameSchedule(CURRENT, next)).toEqual([
      { field: 'homeEntryId', from: HOME, to: AWAY },
      { field: 'awayEntryId', from: AWAY, to: HOME },
    ]);
  });
});

describe('toGameChangeRecords', () => {
  it('gives every item of one request the same instant, actor and reason', () => {
    const at = new Date('2027-03-01T18:30:00.000Z');
    const drafts = diffGameSchedule(CURRENT, { ...CURRENT, homeEntryId: AWAY, awayEntryId: HOME });

    const records = toGameChangeRecords(drafts, at, ACTOR, 'Fake reason: field maintenance');

    expect(records).toEqual([
      { field: 'homeEntryId', from: HOME, to: AWAY, at, actorId: ACTOR, reason: 'Fake reason: field maintenance' },
      { field: 'awayEntryId', from: AWAY, to: HOME, at, actorId: ACTOR, reason: 'Fake reason: field maintenance' },
    ]);
  });
});

describe('what a change moves', () => {
  it('tells apart a change of the start, the venue and the teams', () => {
    const startOnly = diffGameSchedule(CURRENT, { ...CURRENT, startsAt: new Date('2027-03-07T18:00:00.000Z') });
    const venueOnly = diffGameSchedule(CURRENT, { ...CURRENT, venueId: OTHER_VENUE });
    const awayOnly = diffGameSchedule(CURRENT, { ...CURRENT, awayEntryId: THIRD });

    expect([changesStart(startOnly), changesVenue(startOnly), changesTeams(startOnly)]).toEqual([true, false, false]);
    expect([changesStart(venueOnly), changesVenue(venueOnly), changesTeams(venueOnly)]).toEqual([false, true, false]);
    expect([changesStart(awayOnly), changesVenue(awayOnly), changesTeams(awayOnly)]).toEqual([false, false, true]);
  });
});
