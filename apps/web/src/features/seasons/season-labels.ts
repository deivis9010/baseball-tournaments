import {
  isSeasonYearEnded,
  SEASON_STATUS_TRANSITIONS,
  SEASON_STATUSES,
  type SeasonResponse,
  type SeasonStatus,
} from '@baseball-tournaments/contracts/baseball';

import type { TranslateFunction, TranslationKey } from '../../core/i18n/types';

/** Text of each season status. A status without a text fails typecheck. */
export const SEASON_STATUS_TEXTS: Readonly<Record<SeasonStatus, TranslationKey>> = {
  planned: 'seasons.status.planned',
  active: 'seasons.status.active',
  finished: 'seasons.status.finished',
};

/**
 * The name people see for a season: its own `name`, or the translated default built from the year
 * ("Temporada 2026"). The default is only shown, never sent to the API.
 */
export function seasonLabel(season: Pick<SeasonResponse, 'name' | 'year'>, t: TranslateFunction): string {
  return season.name ?? t('seasons.defaultName', { year: season.year });
}

/** The statuses a season may move to next (`SEASON_STATUS_TRANSITIONS`); none once it is finished. */
export function nextSeasonStatuses(status: SeasonStatus): readonly SeasonStatus[] {
  return SEASON_STATUS_TRANSITIONS[status];
}

/**
 * Whether the season shows the "the year has ended, close it" alert: its calendar year is over
 * (`isSeasonYearEnded`, `today` as `YYYY-MM-DD`) and it is not `finished` yet. Nothing closes it on
 * its own; the board does it by hand.
 */
export function seasonNeedsClosing(season: Pick<SeasonResponse, 'status' | 'year'>, today: string): boolean {
  return season.status !== SEASON_STATUSES.FINISHED && isSeasonYearEnded(season.year, today);
}
