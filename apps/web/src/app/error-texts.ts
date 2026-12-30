import { BASEBALL_ERROR_CODES, type BaseballErrorCode, GAME_LIMITS } from '@baseball-tournaments/contracts/baseball';

import type { ErrorText, ErrorTextResolver } from '../core/http/translate-error';
import type { TranslationKey } from '../core/i18n/types';

/**
 * Text of each baseball error code (ADR 0012), with its params when the message interpolates a limit of
 * the contracts. A code without a text, or a key without a message, fails typecheck.
 */
export const BASEBALL_ERROR_TEXTS = {
  CATEGORY_NOT_FOUND: 'baseballErrors.CATEGORY_NOT_FOUND',
  CATEGORY_NAME_TAKEN: 'baseballErrors.CATEGORY_NAME_TAKEN',
  CATEGORY_SLUG_TAKEN: 'baseballErrors.CATEGORY_SLUG_TAKEN',
  CATEGORY_INACTIVE: 'baseballErrors.CATEGORY_INACTIVE',
  CATEGORY_IN_USE: 'baseballErrors.CATEGORY_IN_USE',
  SEASON_NOT_FOUND: 'baseballErrors.SEASON_NOT_FOUND',
  SEASON_YEAR_TAKEN: 'baseballErrors.SEASON_YEAR_TAKEN',
  SEASON_FINISHED: 'baseballErrors.SEASON_FINISHED',
  SEASON_HAS_TOURNAMENTS: 'baseballErrors.SEASON_HAS_TOURNAMENTS',
  SEASON_STATUS_TRANSITION_INVALID: 'baseballErrors.SEASON_STATUS_TRANSITION_INVALID',
  TOURNAMENT_NOT_FOUND: 'baseballErrors.TOURNAMENT_NOT_FOUND',
  TOURNAMENT_NAME_TAKEN: 'baseballErrors.TOURNAMENT_NAME_TAKEN',
  TOURNAMENT_SLUG_TAKEN: 'baseballErrors.TOURNAMENT_SLUG_TAKEN',
  TOURNAMENT_DATES_INVALID: 'baseballErrors.TOURNAMENT_DATES_INVALID',
  TOURNAMENT_START_OUTSIDE_SEASON_YEAR: 'baseballErrors.TOURNAMENT_START_OUTSIDE_SEASON_YEAR',
  TOURNAMENT_END_TOO_LATE: 'baseballErrors.TOURNAMENT_END_TOO_LATE',
  TOURNAMENT_STATUS_TRANSITION_INVALID: 'baseballErrors.TOURNAMENT_STATUS_TRANSITION_INVALID',
  TOURNAMENT_NOT_DRAFT: 'baseballErrors.TOURNAMENT_NOT_DRAFT',
  TOURNAMENT_CLOSED: 'baseballErrors.TOURNAMENT_CLOSED',
  TOURNAMENT_HAS_TEAMS: 'baseballErrors.TOURNAMENT_HAS_TEAMS',
  VENUE_NOT_FOUND: 'baseballErrors.VENUE_NOT_FOUND',
  VENUE_NAME_TAKEN: 'baseballErrors.VENUE_NAME_TAKEN',
  VENUE_INACTIVE: 'baseballErrors.VENUE_INACTIVE',
  UMPIRE_NOT_FOUND: 'baseballErrors.UMPIRE_NOT_FOUND',
  UMPIRE_NAME_TAKEN: 'baseballErrors.UMPIRE_NAME_TAKEN',
  UMPIRE_INACTIVE: 'baseballErrors.UMPIRE_INACTIVE',
  TEAM_NOT_FOUND: 'baseballErrors.TEAM_NOT_FOUND',
  TEAM_NAME_TAKEN: 'baseballErrors.TEAM_NAME_TAKEN',
  TEAM_SLUG_TAKEN: 'baseballErrors.TEAM_SLUG_TAKEN',
  TEAM_INACTIVE: 'baseballErrors.TEAM_INACTIVE',
  TEAM_ENTRY_NOT_FOUND: 'baseballErrors.TEAM_ENTRY_NOT_FOUND',
  TEAM_ENTRY_EXISTS: 'baseballErrors.TEAM_ENTRY_EXISTS',
  PLAYER_NOT_FOUND: 'baseballErrors.PLAYER_NOT_FOUND',
  PLAYER_REVISION_CONFLICT: 'baseballErrors.PLAYER_REVISION_CONFLICT',
  PLAYER_CURP_INVALID: 'baseballErrors.PLAYER_CURP_INVALID',
  PLAYER_CURP_TAKEN: 'baseballErrors.PLAYER_CURP_TAKEN',
  PLAYER_CURP_ALREADY_SET: 'baseballErrors.PLAYER_CURP_ALREADY_SET',
  PLAYER_CURP_MINOR: 'baseballErrors.PLAYER_CURP_MINOR',
  PLAYER_NOTICE_NOT_ACCEPTED: 'baseballErrors.PLAYER_NOTICE_NOT_ACCEPTED',
  PLAYER_CURP_NOT_SET: 'baseballErrors.PLAYER_CURP_NOT_SET',
  ROSTER_ENTRY_NOT_FOUND: 'baseballErrors.ROSTER_ENTRY_NOT_FOUND',
  ROSTER_PLAYER_ALREADY_REGISTERED: 'baseballErrors.ROSTER_PLAYER_ALREADY_REGISTERED',
  ROSTER_TRANSFER_LIMIT_REACHED: 'baseballErrors.ROSTER_TRANSFER_LIMIT_REACHED',
  ROSTER_ONE_CATEGORY_PER_SEASON: 'baseballErrors.ROSTER_ONE_CATEGORY_PER_SEASON',
  ROSTER_NUMBER_INVALID: 'baseballErrors.ROSTER_NUMBER_INVALID',
  ROSTER_NUMBER_TAKEN: 'baseballErrors.ROSTER_NUMBER_TAKEN',
  ROSTER_ENTRY_REVISION_CONFLICT: 'baseballErrors.ROSTER_ENTRY_REVISION_CONFLICT',
  ROSTER_STATUS_TRANSITION_INVALID: 'baseballErrors.ROSTER_STATUS_TRANSITION_INVALID',
  ROSTER_CURP_REQUIRED: 'baseballErrors.ROSTER_CURP_REQUIRED',
  GAME_NOT_FOUND: 'baseballErrors.GAME_NOT_FOUND',
  GAME_TEAMS_SAME: 'baseballErrors.GAME_TEAMS_SAME',
  GAME_DATE_OUTSIDE_TOURNAMENT: 'baseballErrors.GAME_DATE_OUTSIDE_TOURNAMENT',
  GAME_REASON_REQUIRED: 'baseballErrors.GAME_REASON_REQUIRED',
  GAME_UMPIRES_INVALID: {
    key: 'baseballErrors.GAME_UMPIRES_INVALID',
    params: { max: GAME_LIMITS.umpires.maxItems },
  },
  GAME_TEAM_BUSY: 'baseballErrors.GAME_TEAM_BUSY',
  GAME_VENUE_BUSY: 'baseballErrors.GAME_VENUE_BUSY',
  GAME_UMPIRE_BUSY: 'baseballErrors.GAME_UMPIRE_BUSY',
  GAME_REVISION_CONFLICT: 'baseballErrors.GAME_REVISION_CONFLICT',
  GAME_STATUS_TRANSITION_INVALID: 'baseballErrors.GAME_STATUS_TRANSITION_INVALID',
  GAME_CANCELLED: 'baseballErrors.GAME_CANCELLED',
  GAME_RESULT_LOCKED: 'baseballErrors.GAME_RESULT_LOCKED',
  GAME_SCORER_INVALID: 'baseballErrors.GAME_SCORER_INVALID',
} as const satisfies Readonly<Record<BaseballErrorCode, TranslationKey | ErrorText>>;

const KNOWN_BASEBALL_CODES: readonly string[] = Object.values(BASEBALL_ERROR_CODES);

function isBaseballErrorCode(code: string): code is BaseballErrorCode {
  return KNOWN_BASEBALL_CODES.includes(code);
}

/** Gives core the texts of the baseball error codes; any other code gets core's generic text. */
export const baseballErrorText: ErrorTextResolver = (code) =>
  isBaseballErrorCode(code) ? BASEBALL_ERROR_TEXTS[code] : undefined;
