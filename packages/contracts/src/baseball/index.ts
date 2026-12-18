/**
 * Baseball domain contracts: league roles, error codes, and the request and response shapes of
 * categories, seasons, tournaments (with their settings), venues and teams, plus the shared date and
 * status rules. This entry may import `../core`, never the other way round.
 */
export { CATEGORY_LIMITS } from './categories.js';
export type { CategoryResponse, CreateCategoryRequest, UpdateCategoryRequest } from './categories.js';
export {
  CALENDAR_DATE_PATTERN,
  isCalendarDate,
  isSeasonYearEnded,
  TOURNAMENT_END_YEARS_AFTER_SEASON,
  tournamentDateBounds,
  validateTournamentDates,
  yearOf,
} from './dates.js';
export type { TournamentDateBounds, TournamentDatesErrorCode } from './dates.js';
export {
  BASEBALL_ERROR_CODES,
  CATEGORY_ERROR_CODES,
  SEASON_ERROR_CODES,
  TEAM_ERROR_CODES,
  TOURNAMENT_ERROR_CODES,
  VENUE_ERROR_CODES,
} from './errors.js';
export type { BaseballErrorCode } from './errors.js';
export { HEX_COLOR_PATTERN, SLUG_PATTERN } from './patterns.js';
export { LEAGUE_ROLES } from './roles.js';
export type { LeagueMembership, LeagueRole } from './roles.js';
export { SEASON_LIMITS, SEASON_STATUS_TRANSITIONS, SEASON_STATUSES, SEASON_YEAR_LIMITS } from './seasons.js';
export type { CreateSeasonRequest, SeasonResponse, SeasonStatus, UpdateSeasonRequest } from './seasons.js';
export { TEAM_LIMITS } from './teams.js';
export type { CreateTeamRequest, TeamColors, TeamResponse, UpdateTeamRequest } from './teams.js';
export {
  DEFAULT_TOURNAMENT_SETTINGS,
  GAME_TIEBREAK_METHODS,
  SETTINGS_CHANGE_REASON_MAX_LENGTH,
  SETTINGS_LIMITS,
} from './tournament-settings.js';
export type {
  GameTiebreak,
  GameTiebreakMethod,
  JsonValue,
  OptionalSettingKey,
  RosterDeadline,
  SettingsChange,
  TournamentSettings,
  TournamentSettingsChanges,
  UpdateTournamentSettingsRequest,
} from './tournament-settings.js';
export { SPORTS, TOURNAMENT_LIMITS, TOURNAMENT_STATUS_TRANSITIONS, TOURNAMENT_STATUSES } from './tournaments.js';
export type {
  CreateTournamentRequest,
  Sport,
  TournamentResponse,
  TournamentStatus,
  UpdateTournamentRequest,
} from './tournaments.js';
export { canTransition } from './transitions.js';
export type { StatusTransitions, UpdateStatusRequest } from './transitions.js';
export { VENUE_LIMITS } from './venues.js';
export type { CreateVenueRequest, GeoLocation, UpdateVenueRequest, VenueResponse } from './venues.js';
