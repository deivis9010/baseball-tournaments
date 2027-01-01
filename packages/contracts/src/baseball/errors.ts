/**
 * Error codes of the baseball domain, grouped by area. Stable and UPPER_SNAKE_CASE: the web translates
 * them, so a code is never renamed once released. Every code starts with its area (`CATEGORY_`,
 * `SEASON_`...) so it never clashes with a core code or another area (ADR 0012). The API passes these
 * same objects to `defineErrorCodes`.
 */

/** Codes of the league's category catalog. `CATEGORY_IN_USE`: a tournament references it. */
export const CATEGORY_ERROR_CODES = {
  CATEGORY_NOT_FOUND: 'CATEGORY_NOT_FOUND',
  CATEGORY_NAME_TAKEN: 'CATEGORY_NAME_TAKEN',
  CATEGORY_SLUG_TAKEN: 'CATEGORY_SLUG_TAKEN',
  CATEGORY_INACTIVE: 'CATEGORY_INACTIVE',
  CATEGORY_IN_USE: 'CATEGORY_IN_USE',
} as const;

/** Codes of seasons. `SEASON_FINISHED`: a closed season accepts no new tournaments. */
export const SEASON_ERROR_CODES = {
  SEASON_NOT_FOUND: 'SEASON_NOT_FOUND',
  SEASON_YEAR_TAKEN: 'SEASON_YEAR_TAKEN',
  SEASON_FINISHED: 'SEASON_FINISHED',
  SEASON_HAS_TOURNAMENTS: 'SEASON_HAS_TOURNAMENTS',
  SEASON_STATUS_TRANSITION_INVALID: 'SEASON_STATUS_TRANSITION_INVALID',
} as const;

/**
 * Codes of tournaments. The date codes come from `validateTournamentDates`:
 * `TOURNAMENT_DATES_INVALID` (`endsOn` before `startsOn`), `TOURNAMENT_START_OUTSIDE_SEASON_YEAR`
 * (`startsOn` not in the season's year) and `TOURNAMENT_END_TOO_LATE` (`endsOn` after December 31 of
 * the following year). `TOURNAMENT_NOT_DRAFT`: the change is only allowed while the tournament is a draft.
 * `TOURNAMENT_CLOSED`: the tournament is `finished` or `cancelled`, so its settings and teams no longer
 * change. `TOURNAMENT_HAS_TEAMS`: a draft with registered teams is not deleted (cancel it instead).
 */
export const TOURNAMENT_ERROR_CODES = {
  TOURNAMENT_NOT_FOUND: 'TOURNAMENT_NOT_FOUND',
  TOURNAMENT_NAME_TAKEN: 'TOURNAMENT_NAME_TAKEN',
  TOURNAMENT_SLUG_TAKEN: 'TOURNAMENT_SLUG_TAKEN',
  TOURNAMENT_DATES_INVALID: 'TOURNAMENT_DATES_INVALID',
  TOURNAMENT_START_OUTSIDE_SEASON_YEAR: 'TOURNAMENT_START_OUTSIDE_SEASON_YEAR',
  TOURNAMENT_END_TOO_LATE: 'TOURNAMENT_END_TOO_LATE',
  TOURNAMENT_STATUS_TRANSITION_INVALID: 'TOURNAMENT_STATUS_TRANSITION_INVALID',
  TOURNAMENT_NOT_DRAFT: 'TOURNAMENT_NOT_DRAFT',
  TOURNAMENT_CLOSED: 'TOURNAMENT_CLOSED',
  TOURNAMENT_HAS_TEAMS: 'TOURNAMENT_HAS_TEAMS',
} as const;

/** Codes of venues. `VENUE_INACTIVE`: a deactivated venue cannot host a new game. */
export const VENUE_ERROR_CODES = {
  VENUE_NOT_FOUND: 'VENUE_NOT_FOUND',
  VENUE_NAME_TAKEN: 'VENUE_NAME_TAKEN',
  VENUE_INACTIVE: 'VENUE_INACTIVE',
} as const;

/** Codes of the league's umpire catalog. `UMPIRE_INACTIVE`: a deactivated umpire cannot be assigned to a game. */
export const UMPIRE_ERROR_CODES = {
  UMPIRE_NOT_FOUND: 'UMPIRE_NOT_FOUND',
  UMPIRE_NAME_TAKEN: 'UMPIRE_NAME_TAKEN',
  UMPIRE_INACTIVE: 'UMPIRE_INACTIVE',
} as const;

/** Codes of teams. `TEAM_INACTIVE`: a deactivated team cannot be registered in a tournament. */
export const TEAM_ERROR_CODES = {
  TEAM_NOT_FOUND: 'TEAM_NOT_FOUND',
  TEAM_NAME_TAKEN: 'TEAM_NAME_TAKEN',
  TEAM_SLUG_TAKEN: 'TEAM_SLUG_TAKEN',
  TEAM_INACTIVE: 'TEAM_INACTIVE',
} as const;

/**
 * Codes of team entries (a team registered in a tournament). `TEAM_ENTRY_EXISTS`: the team is already
 * registered.
 */
export const TEAM_ENTRY_ERROR_CODES = {
  TEAM_ENTRY_NOT_FOUND: 'TEAM_ENTRY_NOT_FOUND',
  TEAM_ENTRY_EXISTS: 'TEAM_ENTRY_EXISTS',
} as const;

/**
 * Codes of players. `PLAYER_REVISION_CONFLICT`: someone else changed the player after it was read.
 * `PLAYER_CURP_TAKEN`: another player of the league has that CURP (never says who).
 * `PLAYER_CURP_ALREADY_SET`: the player has a CURP and the request does not ask to replace it.
 * `PLAYER_CURP_MINOR`: the person is under 18 today. `PLAYER_NOTICE_NOT_ACCEPTED`: the privacy notice was
 * not accepted, or its version is not the current one. `PLAYER_CURP_NOT_SET`: the player exists but has no
 * CURP, so there is nothing to reveal.
 */
export const PLAYER_ERROR_CODES = {
  PLAYER_NOT_FOUND: 'PLAYER_NOT_FOUND',
  PLAYER_REVISION_CONFLICT: 'PLAYER_REVISION_CONFLICT',
  PLAYER_CURP_INVALID: 'PLAYER_CURP_INVALID',
  PLAYER_CURP_TAKEN: 'PLAYER_CURP_TAKEN',
  PLAYER_CURP_ALREADY_SET: 'PLAYER_CURP_ALREADY_SET',
  PLAYER_CURP_MINOR: 'PLAYER_CURP_MINOR',
  PLAYER_NOTICE_NOT_ACCEPTED: 'PLAYER_NOTICE_NOT_ACCEPTED',
  PLAYER_CURP_NOT_SET: 'PLAYER_CURP_NOT_SET',
} as const;

/**
 * Codes of roster entries. `ROSTER_PLAYER_ALREADY_REGISTERED`: the player has an active entry in the
 * tournament (a manager never learns with which team). `ROSTER_TRANSFER_LIMIT_REACHED`: the player has
 * been on as many teams of the tournament as `transfersPerPlayer` allows. `ROSTER_ONE_CATEGORY_PER_SEASON`:
 * the tournament allows one category per season and the player is active in another tournament of the
 * season. `ROSTER_NUMBER_INVALID`: not a whole number from 0 to 99. `ROSTER_NUMBER_TAKEN`: another
 * active player of the team has that number (on approval: another approved one).
 * `ROSTER_ENTRY_REVISION_CONFLICT`: the entry changed after the revision the decision is based on.
 * `ROSTER_STATUS_TRANSITION_INVALID`: the entry is not `proposed`. `ROSTER_CURP_REQUIRED`: approving a
 * player without a CURP needs the reason of an exception.
 */
export const ROSTER_ERROR_CODES = {
  ROSTER_ENTRY_NOT_FOUND: 'ROSTER_ENTRY_NOT_FOUND',
  ROSTER_PLAYER_ALREADY_REGISTERED: 'ROSTER_PLAYER_ALREADY_REGISTERED',
  ROSTER_TRANSFER_LIMIT_REACHED: 'ROSTER_TRANSFER_LIMIT_REACHED',
  ROSTER_ONE_CATEGORY_PER_SEASON: 'ROSTER_ONE_CATEGORY_PER_SEASON',
  ROSTER_NUMBER_INVALID: 'ROSTER_NUMBER_INVALID',
  ROSTER_NUMBER_TAKEN: 'ROSTER_NUMBER_TAKEN',
  ROSTER_ENTRY_REVISION_CONFLICT: 'ROSTER_ENTRY_REVISION_CONFLICT',
  ROSTER_STATUS_TRANSITION_INVALID: 'ROSTER_STATUS_TRANSITION_INVALID',
  ROSTER_CURP_REQUIRED: 'ROSTER_CURP_REQUIRED',
} as const;

/**
 * Codes of games. `GAME_TEAMS_SAME`: home and away are the same team entry.
 * `GAME_DATE_OUTSIDE_TOURNAMENT`: the league date of the game is before `startsOn` or after `endsOn` of
 * the tournament. `GAME_REASON_REQUIRED`: the change needs a reason. `GAME_UMPIRES_INVALID`: the umpire
 * list repeats an umpire or is too long. `GAME_TEAM_BUSY`, `GAME_VENUE_BUSY`, `GAME_UMPIRE_BUSY`: a team,
 * the venue or an umpire already has a game at that time. `GAME_REVISION_CONFLICT`: the game changed
 * after the revision the change is based on. `GAME_STATUS_TRANSITION_INVALID`: the game cannot move to
 * that status. `GAME_CANCELLED`: a cancelled game no longer changes. `GAME_RESULT_LOCKED`: the game's
 * result is in the review flow (`submitted`, `returned` or `published`), so its schedule, status, umpires
 * and scorer no longer change. `GAME_SCORER_INVALID`: the scorer
 * set on a game is not an active account with a `scorer` membership of the league.
 *
 * Capture of the result (the scorer's report): `GAME_NOT_CAPTURABLE`: the game is not `scheduled` or
 * `returned`. `GAME_NOT_STARTED`: the league date of the game has not arrived yet.
 * `GAME_REPORT_NOT_FOUND`: the game has no report yet. `GAME_REPORT_REVISION_CONFLICT`: the draft changed
 * after the revision the save is based on (or someone saved the first draft meanwhile).
 * `GAME_RESULT_TIED`: equal runs without a valid tiebreak (a winner that is one of the two teams).
 * `GAME_TIEBREAK_NOT_ALLOWED`: the tournament does not decide ties by coin toss.
 * `GAME_PARTICIPANTS_INVALID`: a team without participants, a participant of neither team, a roster
 * entry repeated, or one player marked twice through two roster entries (`details.rosterEntryIds`). `GAME_PARTICIPANT_INVALID`: a roster entry that may not play for that side that day
 * (`details.rosterEntryId`).
 *
 * Correction of a published result (board): `GAME_CORRECTION_UNCHANGED`: the corrected report has the
 * same score, innings, coin toss and participants (with their sheet numbers) as the published one.
 */
export const GAME_ERROR_CODES = {
  GAME_NOT_FOUND: 'GAME_NOT_FOUND',
  GAME_TEAMS_SAME: 'GAME_TEAMS_SAME',
  GAME_DATE_OUTSIDE_TOURNAMENT: 'GAME_DATE_OUTSIDE_TOURNAMENT',
  GAME_REASON_REQUIRED: 'GAME_REASON_REQUIRED',
  GAME_UMPIRES_INVALID: 'GAME_UMPIRES_INVALID',
  GAME_TEAM_BUSY: 'GAME_TEAM_BUSY',
  GAME_VENUE_BUSY: 'GAME_VENUE_BUSY',
  GAME_UMPIRE_BUSY: 'GAME_UMPIRE_BUSY',
  GAME_REVISION_CONFLICT: 'GAME_REVISION_CONFLICT',
  GAME_STATUS_TRANSITION_INVALID: 'GAME_STATUS_TRANSITION_INVALID',
  GAME_CANCELLED: 'GAME_CANCELLED',
  GAME_RESULT_LOCKED: 'GAME_RESULT_LOCKED',
  GAME_SCORER_INVALID: 'GAME_SCORER_INVALID',
  GAME_NOT_CAPTURABLE: 'GAME_NOT_CAPTURABLE',
  GAME_NOT_STARTED: 'GAME_NOT_STARTED',
  GAME_REPORT_NOT_FOUND: 'GAME_REPORT_NOT_FOUND',
  GAME_REPORT_REVISION_CONFLICT: 'GAME_REPORT_REVISION_CONFLICT',
  GAME_RESULT_TIED: 'GAME_RESULT_TIED',
  GAME_TIEBREAK_NOT_ALLOWED: 'GAME_TIEBREAK_NOT_ALLOWED',
  GAME_PARTICIPANTS_INVALID: 'GAME_PARTICIPANTS_INVALID',
  GAME_PARTICIPANT_INVALID: 'GAME_PARTICIPANT_INVALID',
  GAME_CORRECTION_UNCHANGED: 'GAME_CORRECTION_UNCHANGED',
} as const;

/** Every error code of the baseball domain, grouped by area above. */
export const BASEBALL_ERROR_CODES = {
  ...CATEGORY_ERROR_CODES,
  ...SEASON_ERROR_CODES,
  ...TOURNAMENT_ERROR_CODES,
  ...VENUE_ERROR_CODES,
  ...UMPIRE_ERROR_CODES,
  ...TEAM_ERROR_CODES,
  ...TEAM_ENTRY_ERROR_CODES,
  ...PLAYER_ERROR_CODES,
  ...ROSTER_ERROR_CODES,
  ...GAME_ERROR_CODES,
} as const;

export type BaseballErrorCode = (typeof BASEBALL_ERROR_CODES)[keyof typeof BASEBALL_ERROR_CODES];
