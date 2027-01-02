import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  GAME_CAPTURABLE_STATUSES,
  GAME_CAPTURE_RESULT_TYPES,
  GAME_REPORT_LIMITS,
  GAME_REPORT_STATUSES,
  GAME_RESULT_TYPES,
  GAME_STATUSES,
  isGameCapturable,
  type GameParticipantInput,
  type GameParticipantsInvalidDetails,
  type GameReportParticipant,
  type GameReportPlayer,
  type GameReportRosterResponse,
  type SaveGameReportDraftRequest,
  type SubmitGameReportRequest,
  type SubmitGameReportResponse,
  GAME_RESULT_CHANGE_REASONS,
  type GameReportResponse,
  type GameReportStatus,
  type GameResult,
  type GameResultTiebreak,
  type GameResultType,
  type ApproveGameReportRequest,
  type CorrectGameReportRequest,
  type GameParticipantsResponse,
  type GameReportReviewResponse,
  type GameResponse,
  type PublishedGameResult,
  type ReturnGameReportRequest,
} from '../../src/baseball/index.js';

describe('GAME_RESULT_TYPES', () => {
  it('names how a game can end', () => {
    expect(Object.values(GAME_RESULT_TYPES)).toEqual([
      'regular',
      'rainShortened',
      'forfeit',
      'doubleForfeit',
      'voided',
    ]);
    expectTypeOf<GameResultType>().toEqualTypeOf<
      'regular' | 'rainShortened' | 'forfeit' | 'doubleForfeit' | 'voided'
    >();
  });
});

describe('GAME_REPORT_STATUSES', () => {
  it('names the statuses of a version of a report', () => {
    expect(Object.values(GAME_REPORT_STATUSES)).toEqual(['draft', 'submitted', 'returned', 'approved', 'superseded']);
    expectTypeOf<GameReportStatus>().toEqualTypeOf<'draft' | 'submitted' | 'returned' | 'approved' | 'superseded'>();
  });
});

describe('game report shapes', () => {
  it('decides a tie only by coin toss, naming the winning entry', () => {
    expectTypeOf<GameResultTiebreak>().toEqualTypeOf<{
      readonly method: 'coinToss';
      readonly winnerEntryId: string;
    }>();
  });

  it('keeps the score, the innings and the type, with an optional tiebreak and winner', () => {
    expectTypeOf<GameResult['homeRuns']>().toEqualTypeOf<number>();
    expectTypeOf<GameResult['awayRuns']>().toEqualTypeOf<number>();
    expectTypeOf<GameResult['inningsPlayed']>().toEqualTypeOf<number>();
    expectTypeOf<GameResult['type']>().toEqualTypeOf<GameResultType>();
    expectTypeOf<GameResult['tiebreak']>().toEqualTypeOf<GameResultTiebreak | undefined>();
    expectTypeOf<GameResult['winnerEntryId']>().toEqualTypeOf<string | undefined>();
  });

  it('names a participant by entry, roster entry and number, with the player hidden as null', () => {
    expectTypeOf<GameReportParticipant['teamEntryId']>().toEqualTypeOf<string>();
    expectTypeOf<GameReportParticipant['rosterEntryId']>().toEqualTypeOf<string>();
    expectTypeOf<GameParticipantsInvalidDetails['rosterEntryIds']>().toEqualTypeOf<readonly string[]>();
    expectTypeOf<GameReportParticipant['number']>().toEqualTypeOf<number>();
    expectTypeOf<GameReportParticipant['sheetNumber']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<GameReportParticipant['player']>().toEqualTypeOf<GameReportPlayer | null>();
  });

  it('takes from the client only the side, the roster entry and the sheet number of a participant', () => {
    expectTypeOf<keyof GameParticipantInput>().toEqualTypeOf<'teamEntryId' | 'rosterEntryId' | 'sheetNumber'>();
    expectTypeOf<SaveGameReportDraftRequest['revision']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<keyof SaveGameReportDraftRequest['result']>().toEqualTypeOf<
      'homeRuns' | 'awayRuns' | 'inningsPlayed' | 'type' | 'tiebreak'
    >();
  });

  it('offers the roster of both sides to the capture', () => {
    expectTypeOf<keyof GameReportRosterResponse>().toEqualTypeOf<'home' | 'away'>();
  });

  it('returns a version of a report with its result, participants and revision', () => {
    expectTypeOf<GameReportResponse['status']>().toEqualTypeOf<GameReportStatus>();
    expectTypeOf<GameReportResponse['result']>().toEqualTypeOf<GameResult>();
    expectTypeOf<GameReportResponse['participants']>().toEqualTypeOf<readonly GameReportParticipant[]>();
    expectTypeOf<GameReportResponse['reviewComment']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<GameReportResponse['version']>().toEqualTypeOf<number | undefined>();
    expectTypeOf<GameReportResponse['revision']>().toEqualTypeOf<number>();
  });
});

describe('isGameCapturable', () => {
  it('lets the scorer capture a scheduled or returned game only', () => {
    expect(GAME_CAPTURABLE_STATUSES).toEqual(['scheduled', 'returned']);
    expect(Object.values(GAME_STATUSES).filter(isGameCapturable)).toEqual(['scheduled', 'returned']);
  });
});

describe('capture limits', () => {
  it('takes runs 0-99, innings 1-20 and only regular results from the scorer', () => {
    expect(GAME_REPORT_LIMITS.runs).toEqual({ min: 0, max: 99 });
    expect(GAME_REPORT_LIMITS.innings).toEqual({ min: 1, max: 20 });
    expect(GAME_REPORT_LIMITS.reviewComment).toEqual({ minLength: 1, maxLength: 500 });
    expect(GAME_CAPTURE_RESULT_TYPES).toEqual(['regular']);
  });
});

describe('SubmitGameReportRequest', () => {
  it('carries the revisions of the game and of the draft the scorer saw', () => {
    const body: SubmitGameReportRequest = { gameRevision: 3, reportRevision: 2 };

    expect(body).toEqual({ gameRevision: 3, reportRevision: 2 });
  });
});

describe('SubmitGameReportResponse', () => {
  it('returns the submitted version and the game status and revision', () => {
    expectTypeOf<SubmitGameReportResponse['report']>().toEqualTypeOf<GameReportResponse>();
    expectTypeOf<SubmitGameReportResponse['game']>().toEqualTypeOf<{
      readonly status: (typeof GAME_STATUSES)[keyof typeof GAME_STATUSES];
      readonly revision: number;
    }>();
    expectTypeOf<GameReportResponse['submittedAt']>().toEqualTypeOf<string | undefined>();
  });
});

describe('GAME_RESULT_CHANGE_REASONS', () => {
  it('names the history reasons the result flow writes', () => {
    expect(GAME_RESULT_CHANGE_REASONS).toEqual({
      SUBMITTED: 'resultSubmitted',
      RETURNED: 'resultReturned',
      PUBLISHED: 'resultPublished',
      CORRECTED: 'resultCorrected',
    });
  });
});

describe('review shapes', () => {
  it('returns with the revisions the board saw and a comment, and approves with the revisions only', () => {
    expectTypeOf<ReturnGameReportRequest>().toEqualTypeOf<{
      readonly gameRevision: number;
      readonly reportRevision: number;
      readonly comment: string;
    }>();
    expectTypeOf<ApproveGameReportRequest>().toEqualTypeOf<{
      readonly gameRevision: number;
      readonly reportRevision: number;
    }>();
    expectTypeOf<GameReportReviewResponse['report']>().toEqualTypeOf<GameReportResponse>();
  });

  it('corrects with the game revision, the whole report as a draft carries it and a reason', () => {
    expectTypeOf<CorrectGameReportRequest>().toEqualTypeOf<{
      readonly gameRevision: number;
      readonly result: SaveGameReportDraftRequest['result'];
      readonly participants: SaveGameReportDraftRequest['participants'];
      readonly reason: string;
    }>();
    expectTypeOf<GameReportResponse['correctionReason']>().toEqualTypeOf<string | undefined>();
  });

  it('shows the published result on the game, with a winner always set', () => {
    expectTypeOf<GameResponse['result']>().toEqualTypeOf<PublishedGameResult | undefined>();
    expectTypeOf<PublishedGameResult['winnerEntryId']>().toEqualTypeOf<string>();
    expectTypeOf<GameParticipantsResponse['participants']>().toEqualTypeOf<readonly GameReportParticipant[]>();
  });
});
