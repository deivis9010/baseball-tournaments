import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  GAME_RESULT_STATUSES,
  GAME_RESULT_TRANSITIONS,
  GAME_STATUS_TRANSITIONS,
  GAME_STATUSES,
  type GameStatus,
  SEASON_STATUS_TRANSITIONS,
  SEASON_STATUSES,
  TOURNAMENT_STATUS_TRANSITIONS,
  TOURNAMENT_STATUSES,
  canTransition,
  type SeasonStatus,
  type StatusTransitions,
  type TournamentStatus,
  type UpdateStatusRequest,
} from '../../src/baseball/index.js';

/** States reachable from `initial`, following the transitions. */
function reachableFrom(transitions: Readonly<Record<string, readonly string[]>>, initial: string): Set<string> {
  const reached = new Set([initial]);
  const pending = [initial];
  for (let state = pending.pop(); state !== undefined; state = pending.pop()) {
    for (const next of transitions[state] ?? []) {
      if (!reached.has(next)) {
        reached.add(next);
        pending.push(next);
      }
    }
  }
  return reached;
}

type TransitionCase = readonly [
  name: string,
  statuses: Readonly<Record<string, string>>,
  transitions: Readonly<Record<string, readonly string[]>>,
  initial: string,
];

const MAPS: readonly TransitionCase[] = [
  ['season', SEASON_STATUSES, SEASON_STATUS_TRANSITIONS, 'planned'],
  ['tournament', TOURNAMENT_STATUSES, TOURNAMENT_STATUS_TRANSITIONS, 'draft'],
];

describe('status transitions', () => {
  it('lists the season and tournament statuses', () => {
    expect(SEASON_STATUSES).toEqual({ PLANNED: 'planned', ACTIVE: 'active', FINISHED: 'finished' });
    expect(TOURNAMENT_STATUSES).toEqual({
      DRAFT: 'draft',
      ACTIVE: 'active',
      FINISHED: 'finished',
      CANCELLED: 'cancelled',
    });
  });

  it('has the agreed edges', () => {
    expect(SEASON_STATUS_TRANSITIONS).toEqual({ planned: ['active'], active: ['finished'], finished: [] });
    expect(TOURNAMENT_STATUS_TRANSITIONS).toEqual({
      draft: ['active', 'cancelled'],
      active: ['finished', 'cancelled'],
      finished: [],
      cancelled: [],
    });
  });

  it.each(MAPS)('has a %s entry for every status and no other', (_name, statuses, transitions) => {
    const keys = Object.keys(transitions).sort();

    expect(keys).toEqual(Object.values(statuses).sort());
  });

  it.each(MAPS)('reaches every %s status from the initial one', (_name, statuses, transitions, initial) => {
    const reached = reachableFrom(transitions, initial);

    expect([...reached].sort()).toEqual(Object.values(statuses).sort());
  });

  it.each(MAPS)('has no %s edge back to an earlier or the same status', (_name, statuses, transitions) => {
    const order: readonly string[] = Object.values(statuses);

    for (const [from, targets] of Object.entries(transitions)) {
      for (const to of targets) {
        expect(order.indexOf(to)).toBeGreaterThan(order.indexOf(from));
      }
    }
  });

  it('makes finished seasons and finished or cancelled tournaments terminal', () => {
    expect(SEASON_STATUS_TRANSITIONS.finished).toEqual([]);
    expect(TOURNAMENT_STATUS_TRANSITIONS.finished).toEqual([]);
    expect(TOURNAMENT_STATUS_TRANSITIONS.cancelled).toEqual([]);
  });

  it('types the maps with their own statuses', () => {
    expectTypeOf(SEASON_STATUS_TRANSITIONS).toExtend<StatusTransitions<SeasonStatus>>();
    expectTypeOf(TOURNAMENT_STATUS_TRANSITIONS).toExtend<StatusTransitions<TournamentStatus>>();
    expectTypeOf<SeasonStatus>().toEqualTypeOf<'planned' | 'active' | 'finished'>();
    expectTypeOf<TournamentStatus>().toEqualTypeOf<'draft' | 'active' | 'finished' | 'cancelled'>();
    expectTypeOf<UpdateStatusRequest<SeasonStatus>['status']>().toEqualTypeOf<SeasonStatus>();
  });
});

describe('game status transitions', () => {
  it('postpones or cancels a scheduled game, reschedules or cancels a postponed one, and ends at cancelled', () => {
    expect(GAME_STATUS_TRANSITIONS).toEqual({
      scheduled: ['postponed', 'cancelled'],
      postponed: ['scheduled', 'cancelled'],
      cancelled: [],
      submitted: [],
      returned: [],
      published: [],
    });
    expectTypeOf(GAME_STATUS_TRANSITIONS).toExtend<StatusTransitions<GameStatus>>();
  });

  it('has an entry for every game status', () => {
    expect(Object.keys(GAME_STATUS_TRANSITIONS).sort()).toEqual(Object.values(GAME_STATUSES).sort());
  });

  it('reaches only the scheduling statuses from scheduled, never a result status', () => {
    expect([...reachableFrom(GAME_STATUS_TRANSITIONS, 'scheduled')].sort()).toEqual([
      'cancelled',
      'postponed',
      'scheduled',
    ]);
    for (const from of Object.values(GAME_STATUSES)) {
      for (const to of GAME_RESULT_STATUSES) {
        expect(canTransition(GAME_STATUS_TRANSITIONS, from, to)).toBe(false);
      }
    }
  });

  it('never moves a game out of a result status', () => {
    for (const from of GAME_RESULT_STATUSES) {
      expect(GAME_STATUS_TRANSITIONS[from]).toEqual([]);
    }
  });

  it('never keeps a game in its own status and never brings back a cancelled one', () => {
    for (const status of Object.values(GAME_STATUSES)) {
      expect(canTransition(GAME_STATUS_TRANSITIONS, status, status)).toBe(false);
      expect(canTransition(GAME_STATUS_TRANSITIONS, 'cancelled', status)).toBe(false);
    }
  });
});

describe('game result transitions', () => {
  it('submits a scheduled game, returns or publishes a submitted one, and submits a returned one again', () => {
    expect(GAME_RESULT_TRANSITIONS).toEqual({
      scheduled: ['submitted'],
      postponed: [],
      cancelled: [],
      submitted: ['returned', 'published'],
      returned: ['submitted'],
      published: [],
    });
    expectTypeOf(GAME_RESULT_TRANSITIONS).toExtend<StatusTransitions<GameStatus>>();
  });

  it('has an entry for every game status and reaches the result statuses from scheduled', () => {
    expect(Object.keys(GAME_RESULT_TRANSITIONS).sort()).toEqual(Object.values(GAME_STATUSES).sort());
    expect([...reachableFrom(GAME_RESULT_TRANSITIONS, 'scheduled')].sort()).toEqual([
      'published',
      'returned',
      'scheduled',
      'submitted',
    ]);
  });

  it('never keeps a game in its own status and never moves a published one', () => {
    for (const status of Object.values(GAME_STATUSES)) {
      expect(canTransition(GAME_RESULT_TRANSITIONS, status, status)).toBe(false);
      expect(canTransition(GAME_RESULT_TRANSITIONS, 'published', status)).toBe(false);
    }
  });
});

describe('canTransition', () => {
  it('allows a forward season edge', () => {
    expect(canTransition(SEASON_STATUS_TRANSITIONS, 'planned', 'active')).toBe(true);
  });

  it('rejects skipping a season status', () => {
    expect(canTransition(SEASON_STATUS_TRANSITIONS, 'planned', 'finished')).toBe(false);
  });

  it('rejects going back', () => {
    expect(canTransition(SEASON_STATUS_TRANSITIONS, 'finished', 'active')).toBe(false);
    expect(canTransition(TOURNAMENT_STATUS_TRANSITIONS, 'active', 'draft')).toBe(false);
  });

  it('rejects staying in the same status', () => {
    expect(canTransition(TOURNAMENT_STATUS_TRANSITIONS, 'active', 'active')).toBe(false);
  });

  it('cancels a tournament only from draft or active', () => {
    expect(canTransition(TOURNAMENT_STATUS_TRANSITIONS, 'draft', 'cancelled')).toBe(true);
    expect(canTransition(TOURNAMENT_STATUS_TRANSITIONS, 'active', 'cancelled')).toBe(true);
    expect(canTransition(TOURNAMENT_STATUS_TRANSITIONS, 'finished', 'cancelled')).toBe(false);
  });

  it('rejects a status that is not in the map', () => {
    // @ts-expect-error 'draft' is not a season status
    const allowed = canTransition(SEASON_STATUS_TRANSITIONS, 'draft', 'active');

    expect(allowed).toBe(false);
  });
});
