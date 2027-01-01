/**
 * Baseball domain contracts: league roles, error codes, and the request and response shapes of
 * categories, seasons, tournaments (with their settings), venues, umpires, games (with the scorer's "my games") and their result reports, teams, team entries, team managers, players and their identity, roster entries, plus
 * the shared date and status rules, the league calendar, the CURP helpers and the privacy notice version. This entry may import
 * `../core`, never the other way round.
 */
export { CATEGORY_LIMITS } from './categories.js';
export type { CategoryResponse, CreateCategoryRequest, UpdateCategoryRequest } from './categories.js';
export {
  computeCurpCheckDigit,
  CURP_INPUT_MAX_LENGTH,
  CURP_LENGTH,
  CURP_MASK_CHAR,
  CURP_PATTERN,
  CURP_STATE_CODES,
  CURP_VISIBLE_CHARS,
  curpBirthDate,
  isValidCurp,
  maskCurp,
  normalizeCurp,
} from './curp.js';
export type { CurpStateCode } from './curp.js';
export {
  CALENDAR_DATE_PATTERN,
  isCalendarDate,
  isSeasonYearEnded,
  isUnderAge,
  TOURNAMENT_END_YEARS_AFTER_SEASON,
  tournamentDateBounds,
  validateTournamentDates,
  yearOf,
} from './dates.js';
export type { TournamentDateBounds, TournamentDatesErrorCode } from './dates.js';
export {
  BASEBALL_ERROR_CODES,
  CATEGORY_ERROR_CODES,
  GAME_ERROR_CODES,
  PLAYER_ERROR_CODES,
  ROSTER_ERROR_CODES,
  SEASON_ERROR_CODES,
  TEAM_ENTRY_ERROR_CODES,
  TEAM_ERROR_CODES,
  TOURNAMENT_ERROR_CODES,
  UMPIRE_ERROR_CODES,
  VENUE_ERROR_CODES,
} from './errors.js';
export type { BaseballErrorCode } from './errors.js';
export {
  GAME_CAPTURABLE_STATUSES,
  GAME_CAPTURE_RESULT_TYPES,
  GAME_REPORT_LIMITS,
  GAME_REPORT_STATUSES,
  GAME_RESULT_TYPES,
  isGameCapturable,
} from './game-reports.js';
export type {
  GameParticipantInput,
  GameParticipantInvalidDetails,
  GameParticipantsInvalidDetails,
  GameReportParticipant,
  GameReportPlayer,
  GameReportResponse,
  GameReportRosterPlayer,
  GameReportRosterResponse,
  GameReportRosterSide,
  GameReportStatus,
  GameResult,
  GameResultInput,
  GameResultTiebreak,
  GameResultType,
  ApproveGameReportRequest,
  CorrectGameReportRequest,
  GameParticipantsResponse,
  GameReportReviewResponse,
  ReturnGameReportRequest,
  SaveGameReportDraftRequest,
  SubmitGameReportRequest,
  SubmitGameReportResponse,
} from './game-reports.js';
export {
  GAME_CHANGE_FIELDS,
  GAME_RESULT_CHANGE_REASONS,
  GAME_LIMITS,
  GAME_MIN_GAP_MINUTES,
  GAME_RESULT_STATUSES,
  GAME_RESULT_TRANSITIONS,
  GAME_STATUS_TRANSITIONS,
  GAME_STATUSES,
  gameScoreLabel,
  isGameResultLocked,
  isValidGameUmpireList,
} from './games.js';
export type {
  ChangeGameStatusRequest,
  CreateGameRequest,
  GameChange,
  GameChangeField,
  GameResultChangeReason,
  GameConflictDetails,
  GameResponse,
  GameSide,
  GameStatus,
  GameUmpire,
  GameUmpireConflictDetails,
  GameVenue,
  ListGamesQuery,
  PublishedGameResult,
  UpdateGameRequest,
} from './games.js';
export {
  LEAGUE_TIME_ZONE,
  leagueDateTimeOf,
  leagueDateTimeToInstant,
  leagueToday,
  TIME_OF_DAY_PATTERN,
} from './league-calendar.js';
export type { LeagueDateTime } from './league-calendar.js';
export { MY_GAME_DEFAULT_STATUSES, MY_GAME_STATUSES } from './my-games.js';
export type { ListMyGamesQuery, MyGameResponse, MyGameStatus, MyGameTournament } from './my-games.js';
export { HEX_COLOR_PATTERN, SLUG_PATTERN } from './patterns.js';
export { CURP_ADULT_AGE, isCurpOfMinor } from './player-identity.js';
export type {
  PlayerIdentityResponse,
  RevealPlayerIdentityResponse,
  SearchPlayerByCurpRequest,
  SetPlayerIdentityRequest,
} from './player-identity.js';
export { HANDEDNESS, PLAYER_LIMITS } from './players.js';
export type {
  CreatePlayerRequest,
  Handedness,
  PlayerListQuery,
  PlayerResponse,
  UpdatePlayerRequest,
} from './players.js';
export { CURP_NOTICE_VERSION } from './privacy-notice.js';
export type { CurpNoticeVersion } from './privacy-notice.js';
export {
  ACTIVE_ROSTER_ENTRY_STATUSES,
  isRosterPlayerHidden,
  isValidRosterNumber,
  PLAYER_POSITIONS,
  ROSTER_DECISIONS,
  ROSTER_ENTRY_STATUSES,
  ROSTER_LIMITS,
  ROSTER_PLAYER_SOURCES,
  ROSTER_REASON_LIMITS,
  ROSTER_STATUS_CHANGES,
} from './rosters.js';
export type {
  ChangeRosterEntryStatusRequest,
  DecideRosterEntryRequest,
  NewRosterPlayer,
  PlayerPosition,
  PlayerRosterHistoryItem,
  ProposedRosterEntryResponse,
  ProposeExistingPlayerRequest,
  ProposeNewPlayerRequest,
  ProposeRosterEntryRequest,
  RosterEntryFields,
  RosterEntryPlayer,
  RosterEntryResponse,
  RosterDecision,
  RosterEntryStatus,
  RosterPlayerRegisteredDetails,
  RosterPlayerSource,
  RosterStatusChange,
  ReleaseRosterEntryRequest,
} from './rosters.js';
export { LEAGUE_ROLES, LEAGUE_SCOPE_TYPES } from './roles.js';
export type { LeagueMembership, LeagueRole, LeagueScopeType } from './roles.js';
export { SEASON_LIMITS, SEASON_STATUS_TRANSITIONS, SEASON_STATUSES, SEASON_YEAR_LIMITS } from './seasons.js';
export type { CreateSeasonRequest, SeasonResponse, SeasonStatus, UpdateSeasonRequest } from './seasons.js';
export { TEAM_ENTRY_STATUSES } from './team-entries.js';
export type { CreateTeamEntryRequest, TeamEntryResponse, TeamEntryStatus, TeamEntryTeam } from './team-entries.js';
export type {
  AssignTeamManagerRequest,
  MyTeamResponse,
  MyTeamTournament,
  TeamManagerCandidateResponse,
  TeamManagerResponse,
} from './team-managers.js';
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
export type { ScorerResponse } from './scorers.js';
export { UMPIRE_LIMITS } from './umpires.js';
export type { CreateUmpireRequest, UmpireResponse, UpdateUmpireRequest } from './umpires.js';
export { VENUE_LIMITS } from './venues.js';
export type { CreateVenueRequest, GeoLocation, UpdateVenueRequest, VenueResponse } from './venues.js';
