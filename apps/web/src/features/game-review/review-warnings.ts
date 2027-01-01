import {
  GAME_LIMITS,
  GAME_REPORT_LIMITS,
  type GameReportParticipant,
  type GameReportResponse,
  type GameReportRosterResponse,
  ROSTER_ENTRY_STATUSES,
} from '@baseball-tournaments/contracts/baseball';
import { textLength } from '@baseball-tournaments/contracts/core';

/**
 * What the board should look at before publishing, for information only (they never block the approval;
 * the API checks the rules again). `proposed`: the player is on the roster but not approved yet.
 * `sheetNumber`: the number written on the sheet is not the team number. `notOnRoster`: the roster no
 * longer lets the player play that day (released before it, for example): the approval will be refused.
 */
export type ReviewWarningKind = 'proposed' | 'sheetNumber' | 'notOnRoster';

export interface ReviewWarning {
  readonly kind: ReviewWarningKind;
  readonly participant: GameReportParticipant;
}

/** The warnings of a submitted report against the roster of the game's day, in the order of the players. */
export function reviewWarningsOf(report: GameReportResponse, roster: GameReportRosterResponse): ReviewWarning[] {
  const entries = new Map(
    [...roster.home.players, ...roster.away.players].map((player) => [player.rosterEntryId, player]),
  );
  return report.participants.flatMap((participant): ReviewWarning[] => {
    const entry = entries.get(participant.rosterEntryId);
    const warnings: ReviewWarning[] = [];
    if (entry === undefined) {
      warnings.push({ kind: 'notOnRoster', participant });
    } else if (entry.status === ROSTER_ENTRY_STATUSES.PROPOSED) {
      warnings.push({ kind: 'proposed', participant });
    }
    if (participant.sheetNumber !== undefined && participant.sheetNumber !== String(participant.number)) {
      warnings.push({ kind: 'sheetNumber', participant });
    }
    return warnings;
  });
}

/** Problems of the return comment before sending: required once trimmed, within the limit. */
export function returnCommentProblem(comment: string): 'required' | 'tooLong' | undefined {
  const trimmed = comment.trim();
  if (trimmed === '') {
    return 'required';
  }
  return textLength(trimmed) > GAME_REPORT_LIMITS.reviewComment.maxLength ? 'tooLong' : undefined;
}

/** Problems of the reason of a correction before sending: required once trimmed, within `GAME_LIMITS.reason`. */
export function correctionReasonProblem(reason: string): 'required' | 'tooLong' | undefined {
  const trimmed = reason.trim();
  if (trimmed === '') {
    return 'required';
  }
  return textLength(trimmed) > GAME_LIMITS.reason.maxLength ? 'tooLong' : undefined;
}
