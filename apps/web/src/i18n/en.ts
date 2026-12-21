import { coreEn } from '../core/i18n/locales/en';
import type { CoreMessages } from '../core/i18n/locales/es';
import { mergeMessages } from '../core/i18n/merge-messages';
import { categoriesEn } from '../features/categories/i18n/en';
import { leaguesEn } from '../features/leagues/i18n/en';
import { playersEn } from '../features/players/i18n/en';
import { seasonsEn } from '../features/seasons/i18n/en';
import { teamsEn } from '../features/teams/i18n/en';
import { tournamentsEn } from '../features/tournaments/i18n/en';
import { venuesEn } from '../features/venues/i18n/en';
import type { Messages } from './es';

/** The app's own groups, without the core ones. */
type AppMessages = Omit<Messages, keyof CoreMessages>;

/** English texts of the app. Typed against the Spanish shape: a missing or extra key fails typecheck. */
export const en: Messages = mergeMessages<CoreMessages, AppMessages>(coreEn, {
  app: {
    name: 'Pokbol',
    tagline: 'Your league, up to date',
  },
  nav: {
    home: 'Home',
    admin: 'Administration',
    publicSite: 'Public site',
    account: 'My account',
    league: 'League',
  },
  home: {
    title: 'Home',
    description: 'Soon you will find the schedule, results, standings and stats of the tournament here.',
    enter: 'Sign in',
    upcomingTitle: 'What you will see here soon',
    upcoming: {
      schedule: 'Schedule',
      results: 'Results',
      standings: 'Standings',
      stats: 'Stats',
    },
    comingSoon: 'Coming soon',
  },
  admin: {
    notFound: {
      home: 'Go to administration',
    },
  },
  leagues: leaguesEn,
  categories: categoriesEn,
  seasons: seasonsEn,
  tournaments: tournamentsEn,
  venues: venuesEn,
  teams: teamsEn,
  players: playersEn,
  roles: {
    board: 'Board member',
    scorer: 'Scorer',
    manager: 'Manager',
  },
  baseballErrors: {
    CATEGORY_NOT_FOUND: 'We could not find the category. It may have been deleted.',
    CATEGORY_NAME_TAKEN: 'A category with that name already exists. Choose another one.',
    CATEGORY_SLUG_TAKEN: 'A category with that identifier already exists. Choose another one.',
    CATEGORY_INACTIVE: 'The category is deactivated. Activate it or choose another one.',
    CATEGORY_IN_USE: 'The category is used by a tournament and cannot be deleted. You can deactivate it.',
    SEASON_NOT_FOUND: 'We could not find the season. It may have been deleted.',
    SEASON_YEAR_TAKEN: 'A season for that year already exists. Choose another year.',
    SEASON_FINISHED: 'The season has ended and accepts no new tournaments.',
    SEASON_HAS_TOURNAMENTS: 'The season has tournaments and cannot be deleted.',
    SEASON_STATUS_TRANSITION_INVALID: 'The season cannot move to that status. Reload the page and check its status.',
    TOURNAMENT_NOT_FOUND: 'We could not find the tournament. It may have been deleted.',
    TOURNAMENT_NAME_TAKEN: 'A tournament with that name already exists. Choose another one.',
    TOURNAMENT_SLUG_TAKEN: 'A tournament with that identifier already exists. Choose another one.',
    TOURNAMENT_DATES_INVALID: 'The end date cannot be earlier than the start date.',
    TOURNAMENT_START_OUTSIDE_SEASON_YEAR: 'The tournament must start in the year of its season.',
    TOURNAMENT_END_TOO_LATE: 'The tournament must end by December 31 of the year after its season.',
    TOURNAMENT_STATUS_TRANSITION_INVALID:
      'The tournament cannot move to that status. Reload the page and check its status.',
    TOURNAMENT_NOT_DRAFT: 'This change is only allowed while the tournament is a draft.',
    TOURNAMENT_CLOSED: 'The tournament is finished or cancelled; its rules can no longer change.',
    VENUE_NOT_FOUND: 'We could not find the venue. It may have been deleted.',
    VENUE_NAME_TAKEN: 'A venue with that name already exists. Choose another one.',
    TEAM_NOT_FOUND: 'We could not find the team. It may have been deleted.',
    TEAM_NAME_TAKEN: 'A team with that name already exists. Choose another one.',
    TEAM_SLUG_TAKEN: 'A team with that identifier already exists. Choose another one.',
    PLAYER_NOT_FOUND: 'We could not find the player in this league.',
    PLAYER_REVISION_CONFLICT:
      'Someone else changed this player while you were editing. Cancel to see the current data and make your change again.',
  },
});
