import type {
  ApproveGameReportRequest,
  CorrectGameReportRequest,
  GameParticipantsResponse,
  GameReportReviewResponse,
  ReturnGameReportRequest,
} from '@baseball-tournaments/contracts/baseball';

import { ApiError } from '../../../core/http/api-error';
import { WEB_ERROR_CODES } from '../../../core/http/error-codes';
import type { HttpClient } from '../../../core/http/http-client';
import { isGameReportParticipant, isSubmitGameReportResponse } from '../../game-capture/services/game-reports-api';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

/** Narrows an untrusted value to a `GameReportReviewResponse` (the same shape as a submission's answer). */
export function isGameReportReviewResponse(value: unknown): value is GameReportReviewResponse {
  return isSubmitGameReportResponse(value);
}

/** Narrows an untrusted value to a `GameParticipantsResponse`. */
export function isGameParticipantsResponse(value: unknown): value is GameParticipantsResponse {
  return (
    isRecord(value) &&
    typeof value.gameId === 'string' &&
    Array.isArray(value.participants) &&
    value.participants.every(isGameReportParticipant)
  );
}

/**
 * Sends the submitted version back to the scorer with a comment (board), from the revisions the screen
 * showed. Rejects with `400 GAME_REASON_REQUIRED` or `VALIDATION_FAILED`, `403 FORBIDDEN`, `404
 * GAME_NOT_FOUND`, `409 GAME_REVISION_CONFLICT`, `GAME_REPORT_REVISION_CONFLICT`,
 * `GAME_STATUS_TRANSITION_INVALID` or `TOURNAMENT_CLOSED`.
 */
export async function returnGameReport(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  gameId: string,
  body: ReturnGameReportRequest,
): Promise<GameReportReviewResponse> {
  const response = await client.post(`${gamePath(leagueId, tournamentId, gameId)}/report/return`, { body });
  if (!isGameReportReviewResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * Approves the submitted version and publishes the game's result (board). Rejects as a return does, plus
 * the rules of a capture checked again (`409 GAME_PARTICIPANT_INVALID`, `GAME_TIEBREAK_NOT_ALLOWED`...).
 */
export async function approveGameReport(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  gameId: string,
  body: ApproveGameReportRequest,
): Promise<GameReportReviewResponse> {
  const response = await client.post(`${gamePath(leagueId, tournamentId, gameId)}/report/approval`, { body });
  if (!isGameReportReviewResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * Corrects the result of a published game (board) with the whole corrected report and a reason, from the
 * game's revision the screen showed; answers the new approved version and the game. Rejects with `400
 * GAME_REASON_REQUIRED`, `GAME_CORRECTION_UNCHANGED`, `GAME_PARTICIPANTS_INVALID` or `VALIDATION_FAILED`,
 * `403 FORBIDDEN`, `409 GAME_REVISION_CONFLICT`, `GAME_STATUS_TRANSITION_INVALID`, `GAME_PARTICIPANT_INVALID`
 * or `TOURNAMENT_CLOSED` (a cancelled tournament).
 */
export async function correctGameReport(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  gameId: string,
  body: CorrectGameReportRequest,
): Promise<GameReportReviewResponse> {
  const response = await client.post(`${gamePath(leagueId, tournamentId, gameId)}/report/correction`, { body });
  if (!isGameReportReviewResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}

/**
 * Who played a published game (board, scorers of the league and the managers of both teams; `403
 * FORBIDDEN` for anyone else, `404 GAME_REPORT_NOT_FOUND` before it is published).
 */
export async function fetchGameParticipants(
  client: HttpClient,
  leagueId: string,
  tournamentId: string,
  gameId: string,
  signal?: AbortSignal,
): Promise<GameParticipantsResponse> {
  const response = await client.get(`${gamePath(leagueId, tournamentId, gameId)}/participants`, { signal });
  if (!isGameParticipantsResponse(response)) {
    throw unexpectedResponse();
  }
  return response;
}
