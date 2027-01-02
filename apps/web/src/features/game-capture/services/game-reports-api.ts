import {
  BASEBALL_ERROR_CODES,
  GAME_REPORT_STATUSES,
  GAME_RESULT_TYPES,
  GAME_STATUSES,
  type GameReportParticipant,
  type GameReportPlayer,
  type GameReportResponse,
  type GameReportRosterPlayer,
  type GameReportRosterResponse,
  type GameReportRosterSide,
  type GameResponse,
  type GameResult,
  ROSTER_ENTRY_STATUSES,
  type SaveGameReportDraftRequest,
  type SubmitGameReportRequest,
  type SubmitGameReportResponse,
} from '@baseball-tournaments/contracts/baseball';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import type { HttpClient } from '../../../core/http/http-client';
import { isGameResponse } from '../../games/services/games-api';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value);
}

const REPORT_STATUSES: readonly unknown[] = Object.values(GAME_REPORT_STATUSES);
const RESULT_TYPES: readonly unknown[] = Object.values(GAME_RESULT_TYPES);
const ROSTER_STATUSES: readonly unknown[] = Object.values(ROSTER_ENTRY_STATUSES);

function isPlayer(value: unknown): value is GameReportPlayer {
  return (
    isRecord(value) &&
    isNonEmptyString(value.id) &&
    typeof value.firstName === 'string' &&
    typeof value.lastName === 'string'
  );
}

/** Narrows an untrusted value to a `GameResult`. */
function isResult(value: unknown): value is GameResult {
  if (!isRecord(value)) {
    return false;
  }
  const { homeRuns, awayRuns, inningsPlayed, type, tiebreak, winnerEntryId } = value;
  return (
    isWholeNumber(homeRuns) &&
    isWholeNumber(awayRuns) &&
    isWholeNumber(inningsPlayed) &&
    RESULT_TYPES.includes(type) &&
    (tiebreak === undefined ||
      (isRecord(tiebreak) && tiebreak.method === 'coinToss' && isNonEmptyString(tiebreak.winnerEntryId))) &&
    (winnerEntryId === undefined || isNonEmptyString(winnerEntryId))
  );
}

/** Narrows an untrusted value to a participant of a report; shared with the review and the published game. */
export function isGameReportParticipant(value: unknown): value is GameReportParticipant {
  if (!isRecord(value)) {
    return false;
  }
  const { teamEntryId, rosterEntryId, number, sheetNumber, player } = value;
  return (
    isNonEmptyString(teamEntryId) &&
    isNonEmptyString(rosterEntryId) &&
    isWholeNumber(number) &&
    (sheetNumber === undefined || typeof sheetNumber === 'string') &&
    // `null`: a player linked by CURP the caller may not know yet.
    (player === null || isPlayer(player))
  );
}

/** Narrows an untrusted value to a `GameReportResponse` (a draft has no `version`). */
export function isGameReportResponse(value: unknown): value is GameReportResponse {
  if (!isRecord(value)) {
    return false;
  }
  const { id, gameId, version, status, result, participants, reviewComment, correctionReason, revision } = value;
  const { submittedAt, updatedAt } = value;
  return (
    isNonEmptyString(id) &&
    isNonEmptyString(gameId) &&
    (version === undefined || isWholeNumber(version)) &&
    REPORT_STATUSES.includes(status) &&
    isResult(result) &&
    Array.isArray(participants) &&
    participants.every(isGameReportParticipant) &&
    (reviewComment === undefined || typeof reviewComment === 'string') &&
    (correctionReason === undefined || typeof correctionReason === 'string') &&
    isWholeNumber(revision) &&
    (submittedAt === undefined || typeof submittedAt === 'string') &&
    typeof updatedAt === 'string'
  );
}

const GAME_STATUS_VALUES: readonly unknown[] = Object.values(GAME_STATUSES);

/** Narrows an untrusted value to a `SubmitGameReportResponse`. */
export function isSubmitGameReportResponse(value: unknown): value is SubmitGameReportResponse {
  return (
    isRecord(value) &&
    isGameReportResponse(value.report) &&
    isRecord(value.game) &&
    GAME_STATUS_VALUES.includes(value.game.status) &&
    isWholeNumber(value.game.revision)
  );
}

function isRosterPlayer(value: unknown): value is GameReportRosterPlayer {
  if (!isRecord(value)) {
    return false;
  }
  const { rosterEntryId, number, status, player } = value;
  return (
    isNonEmptyString(rosterEntryId) &&
    isWholeNumber(number) &&
    ROSTER_STATUSES.includes(status) &&
    (player === null || isPlayer(player))
  );
}

function isRosterSide(value: unknown): value is GameReportRosterSide {
  return (
    isRecord(value) &&
    isNonEmptyString(value.entryId) &&
    Array.isArray(value.players) &&
    value.players.every(isRosterPlayer)
  );
}

/** Narrows an untrusted value to a `GameReportRosterResponse`. */
export function isGameReportRosterResponse(value: unknown): value is GameReportRosterResponse {
  return isRecord(value) && isRosterSide(value.home) && isRosterSide(value.away);
}

function unexpectedResponse(): ApiError {
  return new ApiError({ status: 200, code: WEB_ERROR_CODES.UNEXPECTED_RESPONSE });
}

/** `/organizations/:leagueId/tournaments/:tournamentId/games/:gameId`. Ids are encoded: they come from the address. */
function gamePath(leagueId: string, tournamentId: string, gameId: string): string {
  return (
    `/organizations/${encodeURIComponent(leagueId)}/tournaments/${encodeURIComponent(tournamentId)}` +
    `/games/${encodeURIComponent(gameId)}`
  );
}

/** The game to capture (any member reads it; a scorer gets it without the scorer field). */
export async function fetchCaptureGame(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  gameId: string,
  signal?: AbortSignal,
): Promise<GameResponse> {
  const response = await client.get(gamePath(leagueId, tournamentId, gameId), { signal });
  if (!isGameResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * The game's draft, or else its latest version, for the board or the assigned scorer; `null` when the
 * game has no report yet (`404 GAME_REPORT_NOT_FOUND`). Any other error rejects (`403 FORBIDDEN`, ...).
 */
export async function fetchGameReport(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  gameId: string,
  signal?: AbortSignal,
): Promise<GameReportResponse | null> {
  try {
    const response = await client.get(`${gamePath(leagueId, tournamentId, gameId)}/report`, { signal });
    if (!isGameReportResponse(response)) {
      throw unexpectedResponse();
    }
    return response;
  } catch (error) {
    if (error instanceof ApiError && error.code === BASEBALL_ERROR_CODES.GAME_REPORT_NOT_FOUND) {
      return null;
    }
    throw error;
  }
}

/** The roster entries of each side that may play on the game's date, by number. */
export async function fetchGameReportRoster(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  gameId: string,
  signal?: AbortSignal,
): Promise<GameReportRosterResponse> {
  const response = await client.get(`${gamePath(leagueId, tournamentId, gameId)}/report/roster`, { signal });
  if (!isGameReportRosterResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * Saves the whole draft (assigned scorer) from the `revision` it read (absent for the first save) and
 * answers it with its new revision. Rejects with `400 VALIDATION_FAILED`, `GAME_RESULT_TIED` or
 * `GAME_PARTICIPANTS_INVALID`, `403 FORBIDDEN`, `404 GAME_NOT_FOUND`, `409 GAME_REPORT_REVISION_CONFLICT`,
 * `GAME_NOT_CAPTURABLE`, `GAME_NOT_STARTED`, `GAME_TIEBREAK_NOT_ALLOWED`, `GAME_PARTICIPANT_INVALID` or
 * `TOURNAMENT_CLOSED`.
 */
export async function saveGameReportDraft(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  gameId: string,
  body: SaveGameReportDraftRequest,
): Promise<GameReportResponse> {
  const response = await client.put(`${gamePath(leagueId, tournamentId, gameId)}/report`, { body });
  if (!isGameReportResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * Sends the draft to the board's review (assigned scorer) with the revisions of the game and of the draft
 * the screen showed; answers the submitted version and the game's new status and revision. Rejects with
 * `403 FORBIDDEN`, `404 GAME_REPORT_NOT_FOUND`, `409 GAME_REVISION_CONFLICT`, `GAME_REPORT_REVISION_CONFLICT`,
 * `GAME_NOT_CAPTURABLE`, `GAME_NOT_STARTED`, `GAME_TIEBREAK_NOT_ALLOWED`, `GAME_PARTICIPANT_INVALID` or
 * `TOURNAMENT_CLOSED`, and the rules of a save again (the roster may have changed).
 */
export async function submitGameReport(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  gameId: string,
  body: SubmitGameReportRequest,
): Promise<SubmitGameReportResponse> {
  const response = await client.post(`${gamePath(leagueId, tournamentId, gameId)}/report/submission`, { body });
  if (!isSubmitGameReportResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}
