import {
  PLAYER_POSITIONS,
  type PlayerPosition,
  type RosterEntryStatus,
} from '@baseball-tournaments/contracts/baseball';

import type { TranslationKey } from '../../core/i18n/types';

/** Text of each roster entry status. A status without a text fails typecheck. */
export const ROSTER_STATUS_TEXTS: Readonly<Record<RosterEntryStatus, TranslationKey>> = {
  provisional: 'rosters.status.provisional',
  proposed: 'rosters.status.proposed',
  approved: 'rosters.status.approved',
  rejected: 'rosters.status.rejected',
  released: 'rosters.status.released',
};

/** Badge color of each status: always next to its text, never the only sign. */
export const ROSTER_STATUS_BADGES: Readonly<Record<RosterEntryStatus, string>> = {
  provisional: 'warning',
  proposed: 'info',
  approved: 'success',
  rejected: 'danger',
  released: 'secondary',
};

/** Text of each position. A position without a text fails typecheck. */
export const POSITION_TEXTS: Readonly<Record<PlayerPosition, TranslationKey>> = {
  pitcher: 'rosters.positions.pitcher',
  catcher: 'rosters.positions.catcher',
  firstBase: 'rosters.positions.firstBase',
  secondBase: 'rosters.positions.secondBase',
  thirdBase: 'rosters.positions.thirdBase',
  shortstop: 'rosters.positions.shortstop',
  leftField: 'rosters.positions.leftField',
  centerField: 'rosters.positions.centerField',
  rightField: 'rosters.positions.rightField',
  designatedHitter: 'rosters.positions.designatedHitter',
};

/** Every position in the order of the scoring numbers. */
export const POSITION_OPTIONS: readonly PlayerPosition[] = Object.values(PLAYER_POSITIONS);
