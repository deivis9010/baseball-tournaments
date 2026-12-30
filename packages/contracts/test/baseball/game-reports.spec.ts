import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  GAME_REPORT_STATUSES,
  GAME_RESULT_TYPES,
  type GameParticipant,
  type GameReportResponse,
  type GameReportStatus,
  type GameResult,
  type GameResultTiebreak,
  type GameResultType,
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

  it('names a participant by entry, roster entry and player, with its number', () => {
    expectTypeOf<GameParticipant['teamEntryId']>().toEqualTypeOf<string>();
    expectTypeOf<GameParticipant['rosterEntryId']>().toEqualTypeOf<string>();
    expectTypeOf<GameParticipant['playerId']>().toEqualTypeOf<string>();
    expectTypeOf<GameParticipant['number']>().toEqualTypeOf<number>();
    expectTypeOf<GameParticipant['sheetNumber']>().toEqualTypeOf<number | undefined>();
  });

  it('returns a version of a report with its result, participants and revision', () => {
    expectTypeOf<GameReportResponse['status']>().toEqualTypeOf<GameReportStatus>();
    expectTypeOf<GameReportResponse['result']>().toEqualTypeOf<GameResult>();
    expectTypeOf<GameReportResponse['participants']>().toEqualTypeOf<readonly GameParticipant[]>();
    expectTypeOf<GameReportResponse['reviewComment']>().toEqualTypeOf<string | undefined>();
    expectTypeOf<GameReportResponse['version']>().toEqualTypeOf<number>();
    expectTypeOf<GameReportResponse['revision']>().toEqualTypeOf<number>();
  });
});
