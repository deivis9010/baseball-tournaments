import { coreEn } from '../core/i18n/locales/en';
import type { CoreMessages } from '../core/i18n/locales/es';
import { mergeMessages } from '../core/i18n/merge-messages';
import { categoriesEn } from '../features/categories/i18n/en';
import { gameCaptureEn } from '../features/game-capture/i18n/en';
import { gameReviewEn } from '../features/game-review/i18n/en';
import { gamesEn } from '../features/games/i18n/en';
import { leagueRolesEn } from '../features/league-roles/i18n/en';
import { leaguesEn } from '../features/leagues/i18n/en';
import { myGamesEn } from '../features/my-games/i18n/en';
import { playersEn } from '../features/players/i18n/en';
import { rostersEn } from '../features/rosters/i18n/en';
import { seasonsEn } from '../features/seasons/i18n/en';
import { teamEntriesEn } from '../features/team-entries/i18n/en';
import { teamManagersEn } from '../features/team-managers/i18n/en';
import { teamsEn } from '../features/teams/i18n/en';
import { tournamentsEn } from '../features/tournaments/i18n/en';
import { umpiresEn } from '../features/umpires/i18n/en';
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
  leagueRoles: leagueRolesEn,
  categories: categoriesEn,
  seasons: seasonsEn,
  tournaments: tournamentsEn,
  venues: venuesEn,
  umpires: umpiresEn,
  teams: teamsEn,
  teamEntries: teamEntriesEn,
  games: gamesEn,
  myGames: myGamesEn,
  gameCapture: gameCaptureEn,
  gameReview: gameReviewEn,
  teamManagers: teamManagersEn,
  players: playersEn,
  rosters: rostersEn,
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
    TOURNAMENT_CLOSED: 'The tournament is finished or cancelled and no longer accepts changes.',
    TOURNAMENT_HAS_TEAMS: 'The tournament has registered teams and cannot be deleted. You can cancel it.',
    VENUE_NOT_FOUND: 'We could not find the venue. It may have been deleted.',
    VENUE_NAME_TAKEN: 'A venue with that name already exists. Choose another one.',
    VENUE_INACTIVE: 'The venue is deactivated. Reactivate it in Venues or choose another one.',
    UMPIRE_NOT_FOUND: 'We could not find the umpire in this league.',
    UMPIRE_NAME_TAKEN: 'An umpire with that name already exists. Choose another one.',
    UMPIRE_INACTIVE: 'The umpire is deactivated. Reactivate it in Umpires to assign it.',
    TEAM_NOT_FOUND: 'We could not find the team. It may have been deleted.',
    TEAM_NAME_TAKEN: 'A team with that name already exists. Choose another one.',
    TEAM_SLUG_TAKEN: 'A team with that identifier already exists. Choose another one.',
    TEAM_INACTIVE: 'The team is deactivated. Reactivate it in Teams to register it.',
    TEAM_ENTRY_NOT_FOUND: 'We could not find that team’s registration in the tournament.',
    TEAM_ENTRY_EXISTS: 'That team is already registered in the tournament.',
    PLAYER_NOT_FOUND: 'We could not find the player in this league.',
    PLAYER_REVISION_CONFLICT:
      'Someone else changed this player while you were editing. Cancel to see the current data and make your change again.',
    PLAYER_CURP_INVALID: 'That CURP is not valid. Check that it is complete and spelled correctly.',
    PLAYER_CURP_TAKEN: 'That CURP is already registered in the league for another player.',
    PLAYER_CURP_ALREADY_SET:
      'This player already has a CURP on record. Cancel to see it and use “Correct CURP” if it needs to change.',
    PLAYER_CURP_MINOR: 'The CURP belongs to a person under 18. We cannot save it for now.',
    PLAYER_NOTICE_NOT_ACCEPTED:
      'The current privacy notice must be accepted. If you already did, reload the page to see the current version.',
    PLAYER_CURP_NOT_SET: 'This player has no CURP on record. Reload the page to see the current data.',
    ROSTER_ENTRY_NOT_FOUND: 'We could not find that player on the roster.',
    ROSTER_PLAYER_ALREADY_REGISTERED: 'That player is already registered in this tournament.',
    ROSTER_TRANSFER_LIMIT_REACHED: 'The player can no longer change teams in this tournament.',
    ROSTER_ONE_CATEGORY_PER_SEASON:
      'The player is already in another tournament of this season, and this tournament allows one category only.',
    ROSTER_NUMBER_INVALID: 'The number must be a whole number from 0 to 99.',
    ROSTER_NUMBER_TAKEN: 'Another player of the team already wears that number. Choose another one.',
    ROSTER_ENTRY_REVISION_CONFLICT:
      'Someone else changed this player on the roster. Reload the roster to see how it is now.',
    ROSTER_STATUS_TRANSITION_INVALID:
      'This player already changed status on the roster (decided or released). Reload the roster to see how it is now.',
    ROSTER_CURP_REQUIRED: 'The player has no CURP: add it or write the reason for the exception to approve them.',
    GAME_NOT_FOUND: 'We could not find the game in this tournament.',
    GAME_TEAMS_SAME: 'A team cannot play itself. Choose two different teams.',
    GAME_DATE_OUTSIDE_TOURNAMENT:
      "The game date is outside the tournament's dates. Choose another one or extend the tournament.",
    GAME_REASON_REQUIRED: 'Write the reason for the change.',
    GAME_UMPIRES_INVALID: 'Check the umpires: choose up to {max} and do not repeat any of them.',
    GAME_TEAM_BUSY: 'One of the teams already has a game less than 2 hours from this time. Choose another time.',
    GAME_VENUE_BUSY:
      'The venue already has a game less than 2 hours from this time, in this or another tournament. Choose another time or venue.',
    GAME_UMPIRE_BUSY:
      'One of the umpires already has a game less than 2 hours from this time, in this or another tournament. Choose another time or another umpire.',
    GAME_REVISION_CONFLICT:
      'Someone else changed this game while you were editing it. Reload the page to see how it is now.',
    GAME_STATUS_TRANSITION_INVALID: 'The game cannot move to that status. Reload the page and check its status.',
    GAME_CANCELLED: 'The game is cancelled and no longer accepts changes.',
    GAME_RESULT_LOCKED:
      'This game already has a submitted or published result: you can no longer change its date, venue, teams, umpires, scorer or status.',
    GAME_SCORER_INVALID:
      'That account is not an active scorer of the league. Reload the page and choose another scorer, or leave the game without one.',
    GAME_NOT_CAPTURABLE:
      'This game can no longer be captured: it is postponed, cancelled, submitted or published. Reload to see it as it is.',
    GAME_NOT_STARTED: 'The game has not been played yet. You can capture it from the day of the game.',
    GAME_REPORT_NOT_FOUND: 'This game has no captured result yet.',
    GAME_REPORT_REVISION_CONFLICT:
      'Someone else saved this draft while you were editing it. Reload to see the latest one before saving.',
    GAME_RESULT_TIED: 'The game cannot end tied: choose which team won the coin toss.',
    GAME_TIEBREAK_NOT_ALLOWED:
      'This tournament does not break ties with a coin toss: the game must go on in extra innings until there is a winner.',
    GAME_PARTICIPANTS_INVALID:
      'Check at least one player of each team and do not repeat any: a player who changed teams plays for only one.',
    GAME_PARTICIPANT_INVALID:
      'One of the checked players can no longer play this game for their team. Reload the roster and remove them.',
    GAME_CORRECTION_UNCHANGED:
      'The correction is the same as the published result: change the score, the innings, the coin toss or the players.',
  },
});
