import type { TranslationKey } from '../../core/i18n/types';

/** Route param that carries the league id. A league is an organization: the id is the organization id. */
export const LEAGUE_ID_PARAM = 'leagueId';

/** Route pattern of the league administration, the parent of every league screen. */
export const LEAGUE_ROUTE = `/admin/leagues/:${LEAGUE_ID_PARAM}`;

/** Sections of a league, in the order the league home lists them. Each one is a child path of the league. */
export const LEAGUE_SECTIONS = [
  'categories',
  'seasons',
  'tournaments',
  'venues',
  'umpires',
  'teams',
  'players',
] as const;

export type LeagueSection = (typeof LEAGUE_SECTIONS)[number];

/** Text of each section. A section without a text fails typecheck. */
export const LEAGUE_SECTION_LABEL_KEYS: Readonly<Record<LeagueSection, TranslationKey>> = {
  categories: 'leagues.sections.categories',
  seasons: 'leagues.sections.seasons',
  tournaments: 'leagues.sections.tournaments',
  venues: 'leagues.sections.venues',
  umpires: 'leagues.sections.umpires',
  teams: 'leagues.sections.teams',
  players: 'leagues.sections.players',
};

/** Path of a league's home, or of one of its sections. The id is encoded: it comes from the address. */
export function leaguePath(leagueId: string, section?: LeagueSection): string {
  const home = `/admin/leagues/${encodeURIComponent(leagueId)}`;
  return section === undefined ? home : `${home}/${section}`;
}

/** Path of the league picker (the administration home), where a league screen sends the user back. */
export const LEAGUE_PICKER_PATH = '/admin';
