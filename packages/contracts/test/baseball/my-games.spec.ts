import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  type GameSide,
  type GameVenue,
  type ListMyGamesQuery,
  MY_GAME_DEFAULT_STATUSES,
  MY_GAME_STATUSES,
  type MyGameResponse,
  type MyGameStatus,
} from '../../src/baseball/index.js';

describe('MY_GAME_STATUSES', () => {
  it('lists the statuses of the scorer’s work, never postponed or cancelled', () => {
    expect(MY_GAME_STATUSES).toEqual(['scheduled', 'returned', 'submitted', 'published']);
    expectTypeOf<MyGameStatus>().toEqualTypeOf<'scheduled' | 'returned' | 'submitted' | 'published'>();
  });

  it('lists by default every game that still needs the scorer, without the published ones', () => {
    expect(MY_GAME_DEFAULT_STATUSES).toEqual(['scheduled', 'returned', 'submitted']);
  });
});

describe('my games shapes', () => {
  it('describes a game of the scorer with its tournament, teams and venue', () => {
    expectTypeOf<MyGameResponse['tournament']>().toEqualTypeOf<{ readonly id: string; readonly name: string }>();
    expectTypeOf<MyGameResponse['home']>().toEqualTypeOf<GameSide>();
    expectTypeOf<MyGameResponse['venue']>().toEqualTypeOf<GameVenue>();
    expectTypeOf<MyGameResponse['status']>().toEqualTypeOf<MyGameStatus>();
    expectTypeOf<ListMyGamesQuery>().toEqualTypeOf<{ readonly status?: MyGameStatus }>();
  });
});
