import { describe, expect, it } from 'vitest';

import {
  captureFormValuesOf,
  changeSheetNumber,
  checkCaptureForm,
  clampRuns,
  EMPTY_CAPTURE_FORM,
  inningsOf,
  pickerPlayersOf,
  sameCaptureValues,
  summaryOfReport,
  summaryOfValues,
  toDraftRequest,
  toggleParticipant,
} from '../../../src/features/game-capture/game-capture-form';
import {
  AWAY_ROSTER_IDS,
  buildGameReport,
  buildGameReportRoster,
  FAKE_AWAY_ENTRY_ID,
  FAKE_HOME_ENTRY_ID,
  HOME_ROSTER_IDS,
} from '../../builders/game-report-response';

const SIDES = { homeEntryId: FAKE_HOME_ENTRY_ID, awayEntryId: FAKE_AWAY_ENTRY_ID };

const FILLED = toggleParticipant(
  toggleParticipant(
    { ...EMPTY_CAPTURE_FORM, homeRuns: 4, awayRuns: 2, innings: ' 7 ' },
    AWAY_ROSTER_IDS[0],
    FAKE_AWAY_ENTRY_ID,
    true,
  ),
  HOME_ROSTER_IDS[0],
  FAKE_HOME_ENTRY_ID,
  true,
);

describe('capture form', () => {
  it('fills the form from a saved report', () => {
    const values = captureFormValuesOf(buildGameReport());

    expect(values).toEqual({
      homeRuns: 5,
      awayRuns: 3,
      innings: '7',
      winnerEntryId: '',
      checked: {
        [HOME_ROSTER_IDS[0]]: { teamEntryId: FAKE_HOME_ENTRY_ID, sheetNumber: '23/7' },
        [AWAY_ROSTER_IDS[0]]: { teamEntryId: FAKE_AWAY_ENTRY_ID, sheetNumber: '' },
      },
    });
    expect(captureFormValuesOf(null)).toBe(EMPTY_CAPTURE_FORM);
  });

  it('keeps runs within 0 and 99', () => {
    expect(clampRuns(-1)).toBe(0);
    expect(clampRuns(120)).toBe(99);
    expect(clampRuns(4.7)).toBe(4);
  });

  it.each([
    ['7', 7],
    [' 20 ', 20],
    ['0', null],
    ['21', null],
    ['7.5', null],
    ['', null],
  ])('reads the innings %j as %j', (text, expected) => {
    expect(inningsOf(text)).toBe(expected);
  });

  it('accepts a full form', () => {
    expect(checkCaptureForm(FILLED, SIDES)).toEqual({});
  });

  it('asks for the innings, the coin toss on a tie and a player of each side', () => {
    expect(checkCaptureForm(EMPTY_CAPTURE_FORM, SIDES)).toEqual({ innings: true, tie: true, home: true, away: true });
  });

  it('flags a sheet number longer than 10 characters', () => {
    const values = changeSheetNumber(FILLED, HOME_ROSTER_IDS[0], '12345678901');

    expect(checkCaptureForm(values, SIDES)).toEqual({ sheetNumbers: [HOME_ROSTER_IDS[0]] });
  });

  it('ignores the sheet number of a player who is not checked, and forgets it when unchecked', () => {
    const unchanged = changeSheetNumber(FILLED, HOME_ROSTER_IDS[1], '9');
    const unchecked = toggleParticipant(FILLED, HOME_ROSTER_IDS[0], FAKE_HOME_ENTRY_ID, false);

    expect(unchanged).toBe(FILLED);
    expect(unchecked.checked[HOME_ROSTER_IDS[0]]).toBeUndefined();
  });

  it('builds the body with home first, trimmed sheet numbers and no tiebreak when the runs differ', () => {
    const values = changeSheetNumber(FILLED, HOME_ROSTER_IDS[0], ' 23 ');

    expect(toDraftRequest(values, SIDES, 3)).toEqual({
      revision: 3,
      result: { homeRuns: 4, awayRuns: 2, inningsPlayed: 7, type: 'regular' },
      participants: [
        { teamEntryId: FAKE_HOME_ENTRY_ID, rosterEntryId: HOME_ROSTER_IDS[0], sheetNumber: '23' },
        { teamEntryId: FAKE_AWAY_ENTRY_ID, rosterEntryId: AWAY_ROSTER_IDS[0] },
      ],
    });
  });

  it('sends the coin toss of a tie and no revision before the first save', () => {
    const tied = { ...FILLED, awayRuns: 4, winnerEntryId: FAKE_AWAY_ENTRY_ID };

    const body = toDraftRequest(tied, SIDES, undefined);

    expect(body).not.toHaveProperty('revision');
    expect(body.result.tiebreak).toEqual({ method: 'coinToss', winnerEntryId: FAKE_AWAY_ENTRY_ID });
  });

  it('refuses to build a body without valid innings', () => {
    expect(() => toDraftRequest(EMPTY_CAPTURE_FORM, SIDES, undefined)).toThrow();
  });

  it('lists the roster of a side, then its saved participants that are no longer on it', () => {
    const stale = '665f1c2a9b1e8a00aaaa0099';
    const report = buildGameReport({
      participants: [
        ...buildGameReport().participants,
        { teamEntryId: FAKE_HOME_ENTRY_ID, rosterEntryId: stale, number: 9, player: null },
      ],
    });

    const home = pickerPlayersOf(buildGameReportRoster(), report, FAKE_HOME_ENTRY_ID);
    const away = pickerPlayersOf(buildGameReportRoster(), report, FAKE_AWAY_ENTRY_ID);

    expect(home.map(({ rosterEntryId, stale: isStale }) => [rosterEntryId, isStale])).toEqual([
      [HOME_ROSTER_IDS[0], false],
      [HOME_ROSTER_IDS[1], false],
      [stale, true],
    ]);
    expect(away.every(({ stale: isStale }) => !isStale)).toBe(true);
  });

  describe('summaries', () => {
    it('summarizes a saved report: runs, innings and players per team', () => {
      expect(summaryOfReport(buildGameReport(), FAKE_HOME_ENTRY_ID)).toEqual({
        homeRuns: 5,
        awayRuns: 3,
        innings: 7,
        homeCount: 1,
        awayCount: 1,
      });
    });

    it('names the coin-toss winner of a tied report', () => {
      const report = buildGameReport({
        result: {
          homeRuns: 2,
          awayRuns: 2,
          inningsPlayed: 9,
          type: 'regular',
          tiebreak: { method: 'coinToss', winnerEntryId: FAKE_AWAY_ENTRY_ID },
        },
      });

      expect(summaryOfReport(report, FAKE_HOME_ENTRY_ID).coinTossWinnerEntryId).toBe(FAKE_AWAY_ENTRY_ID);
    });

    it('summarizes the form, with the winner only on a tie', () => {
      expect(summaryOfValues(FILLED, SIDES)).toEqual({
        homeRuns: 4,
        awayRuns: 2,
        innings: 7,
        homeCount: 1,
        awayCount: 1,
      });
      expect(
        summaryOfValues({ ...FILLED, awayRuns: 4, winnerEntryId: FAKE_HOME_ENTRY_ID }, SIDES).coinTossWinnerEntryId,
      ).toBe(FAKE_HOME_ENTRY_ID);
    });

    it('refuses to summarize a form without valid innings', () => {
      expect(() => summaryOfValues({ ...FILLED, innings: '' }, SIDES)).toThrow();
    });
  });

  describe('sameCaptureValues', () => {
    it('sees the same draft whatever the order of the checked players and the spaces around texts', () => {
      const reordered = {
        ...FILLED,
        innings: '7',
        checked: Object.fromEntries(Object.entries(FILLED.checked).reverse()),
      };

      expect(sameCaptureValues(FILLED, reordered)).toBe(true);
    });

    it.each([
      ['the runs', { ...FILLED, homeRuns: 5 }],
      ['the innings', { ...FILLED, innings: '8' }],
      ['a player', toggleParticipant(FILLED, HOME_ROSTER_IDS[1], FAKE_HOME_ENTRY_ID, true)],
      ['a sheet number', changeSheetNumber(FILLED, AWAY_ROSTER_IDS[0], '12')],
    ])('sees a change of %s', (_case, changed) => {
      expect(sameCaptureValues(FILLED, changed)).toBe(false);
    });

    it('sees a change of the coin-toss winner only on a tie', () => {
      const tied = { ...FILLED, awayRuns: 4, winnerEntryId: FAKE_HOME_ENTRY_ID };

      expect(sameCaptureValues(tied, { ...tied, winnerEntryId: FAKE_AWAY_ENTRY_ID })).toBe(false);
      expect(sameCaptureValues(FILLED, { ...FILLED, winnerEntryId: FAKE_AWAY_ENTRY_ID })).toBe(true);
    });
  });
});
