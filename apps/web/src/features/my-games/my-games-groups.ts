import type { MyGameResponse, MyGameStatus } from '@baseball-tournaments/contracts/baseball';

import type { TranslationKey } from '../../core/i18n/types';

/** The groups of "my games", in the order the screen shows them: what to do first, then what waits. */
export const MY_GAME_GROUPS = ['toCapture', 'returned', 'submitted'] as const;

export type MyGameGroup = (typeof MY_GAME_GROUPS)[number];

/** The status of the games of each group. */
const GROUP_STATUS: Readonly<Record<MyGameGroup, MyGameStatus>> = {
  toCapture: 'scheduled',
  returned: 'returned',
  submitted: 'submitted',
};

/** Heading of each group. A group without a text fails typecheck. */
export const MY_GAME_GROUP_TEXTS: Readonly<Record<MyGameGroup, TranslationKey>> = {
  toCapture: 'myGames.groups.toCapture',
  returned: 'myGames.groups.returned',
  submitted: 'myGames.groups.submitted',
};

/** Empty state of each group. */
export const MY_GAME_EMPTY_TEXTS: Readonly<Record<MyGameGroup, TranslationKey>> = {
  toCapture: 'myGames.empty.toCapture',
  returned: 'myGames.empty.returned',
  submitted: 'myGames.empty.submitted',
};

/**
 * The games of each group, keeping the API's start order. A published game belongs to no group (the
 * default list never has one).
 */
export function groupMyGames(games: readonly MyGameResponse[]): Readonly<Record<MyGameGroup, MyGameResponse[]>> {
  const of = (group: MyGameGroup) => games.filter((game) => game.status === GROUP_STATUS[group]);
  return { toCapture: of('toCapture'), returned: of('returned'), submitted: of('submitted') };
}
