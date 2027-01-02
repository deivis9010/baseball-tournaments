import { describe, expect, it } from 'vitest';

import {
  correctionReasonProblem,
  returnCommentProblem,
  reviewWarningsOf,
} from '../../../src/features/game-review/review-warnings';
import {
  AWAY_ROSTER_IDS,
  buildGameReport,
  buildGameReportRoster,
  buildRosterPlayer,
  FAKE_AWAY_ENTRY_ID,
  FAKE_HOME_ENTRY_ID,
  HOME_ROSTER_IDS,
} from '../../builders/game-report-response';

describe('review warnings', () => {
  it('finds nothing when every player is approved with the team number on the sheet', () => {
    const report = buildGameReport({
      participants: [
        {
          teamEntryId: FAKE_HOME_ENTRY_ID,
          rosterEntryId: HOME_ROSTER_IDS[0],
          number: 1,
          sheetNumber: '1',
          player: null,
        },
        { teamEntryId: FAKE_AWAY_ENTRY_ID, rosterEntryId: AWAY_ROSTER_IDS[0], number: 1, player: null },
      ],
    });

    expect(reviewWarningsOf(report, buildGameReportRoster())).toEqual([]);
  });

  it('warns about a different sheet number, a proposed player and a player off the roster, in order', () => {
    const roster = buildGameReportRoster({
      away: {
        entryId: FAKE_AWAY_ENTRY_ID,
        players: [buildRosterPlayer(AWAY_ROSTER_IDS[0], 1, { status: 'proposed' })],
      },
    });
    const sheet = {
      teamEntryId: FAKE_HOME_ENTRY_ID,
      rosterEntryId: HOME_ROSTER_IDS[0],
      number: 1,
      sheetNumber: '23/7',
      player: null,
    };
    const proposed = { teamEntryId: FAKE_AWAY_ENTRY_ID, rosterEntryId: AWAY_ROSTER_IDS[0], number: 1, player: null };
    const gone = {
      teamEntryId: FAKE_AWAY_ENTRY_ID,
      rosterEntryId: AWAY_ROSTER_IDS[1],
      number: 2,
      sheetNumber: '7',
      player: null,
    };

    const warnings = reviewWarningsOf(buildGameReport({ participants: [sheet, proposed, gone] }), roster);

    expect(warnings.map(({ kind, participant }) => [kind, participant.rosterEntryId])).toEqual([
      ['sheetNumber', HOME_ROSTER_IDS[0]],
      ['proposed', AWAY_ROSTER_IDS[0]],
      ['notOnRoster', AWAY_ROSTER_IDS[1]],
      ['sheetNumber', AWAY_ROSTER_IDS[1]],
    ]);
  });

  it.each([
    ['', 'required'],
    ['   ', 'required'],
    ['Fake: revisa las carreras', undefined],
    [` ${'x'.repeat(500)} `, undefined],
    ['x'.repeat(501), 'tooLong'],
  ] as const)('checks the return comment %#', (comment, problem) => {
    expect(returnCommentProblem(comment)).toBe(problem);
  });

  it.each([
    ['', 'required'],
    ['   ', 'required'],
    ['Fake: una carrera más en la 5a', undefined],
    [` ${'x'.repeat(300)} `, undefined],
    ['x'.repeat(301), 'tooLong'],
  ] as const)('checks the reason of a correction %#', (reason, problem) => {
    expect(correctionReasonProblem(reason)).toBe(problem);
  });
});
