import {
  SEASON_STATUSES,
  type SeasonResponse,
  TOURNAMENT_STATUS_TRANSITIONS,
  type TournamentStatus,
} from '@baseball-tournaments/contracts/baseball';

import type { TranslationKey } from '../../core/i18n/types';
import { leaguePath } from '../leagues/league-paths';

/** Text of each tournament status. A status without a text fails typecheck. */
export const TOURNAMENT_STATUS_TEXTS: Readonly<Record<TournamentStatus, TranslationKey>> = {
  draft: 'tournaments.status.draft',
  active: 'tournaments.status.active',
  finished: 'tournaments.status.finished',
  cancelled: 'tournaments.status.cancelled',
};

/** The statuses a tournament may move to next (`TOURNAMENT_STATUS_TRANSITIONS`); none once it is closed. */
export function nextTournamentStatuses(status: TournamentStatus): readonly TournamentStatus[] {
  return TOURNAMENT_STATUS_TRANSITIONS[status];
}

/** Route param that carries the tournament id on the screens of one tournament (settings, teams, games). */
export const TOURNAMENT_ID_PARAM = 'tournamentId';

/** Path of the settings (rules) screen of a tournament. Ids are encoded: they come from the address. */
export function tournamentSettingsPath(leagueId: string, tournamentId: string): string {
  return `${leaguePath(leagueId, 'tournaments')}/${encodeURIComponent(tournamentId)}/settings`;
}

/** Path of the registered teams screen of a tournament. Ids are encoded: they come from the address. */
export function tournamentTeamsPath(leagueId: string, tournamentId: string): string {
  return `${leaguePath(leagueId, 'tournaments')}/${encodeURIComponent(tournamentId)}/teams`;
}

/** Path of the games screen of a tournament. Ids are encoded: they come from the address. */
export function tournamentGamesPath(leagueId: string, tournamentId: string): string {
  return `${leaguePath(leagueId, 'tournaments')}/${encodeURIComponent(tournamentId)}/games`;
}

/** The seasons a new tournament may go into: every one that is not `finished`, in the given order. */
export function openSeasons(seasons: readonly SeasonResponse[]): SeasonResponse[] {
  return seasons.filter(({ status }) => status !== SEASON_STATUSES.FINISHED);
}

/**
 * The season the tournament list shows first, from `seasons` sorted newest year first (the API's
 * order): the newest `active` one, where the board works day to day; else the newest `planned` one,
 * being prepared; else the newest season. `undefined` when the league has none.
 */
export function defaultSeasonId(seasons: readonly SeasonResponse[]): string | undefined {
  const pick =
    seasons.find(({ status }) => status === SEASON_STATUSES.ACTIVE) ??
    seasons.find(({ status }) => status === SEASON_STATUSES.PLANNED) ??
    seasons[0];
  return pick?.id;
}
