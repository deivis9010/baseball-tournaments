import type { Handedness, PlayerResponse } from '@baseball-tournaments/contracts/baseball';

import type { TranslationKey } from '../../core/i18n/types';
import { leaguePath } from '../leagues/league-paths';

/** Text of each side. A side without a text fails typecheck. */
export const HANDEDNESS_TEXTS: Readonly<Record<Handedness, TranslationKey>> = {
  right: 'players.handedness.right',
  left: 'players.handedness.left',
  switch: 'players.handedness.switch',
};

/** First and last name, as every screen shows a player. */
export function playerFullName({ firstName, lastName }: Pick<PlayerResponse, 'firstName' | 'lastName'>): string {
  return `${firstName} ${lastName}`;
}

/** Route param that carries the player id on the player screen. */
export const PLAYER_ID_PARAM = 'playerId';

/** Path of the screen of a player. Ids are encoded: they may come from the address. */
export function playerPath(leagueId: string, playerId: string): string {
  return `${leaguePath(leagueId, 'players')}/${encodeURIComponent(playerId)}`;
}
