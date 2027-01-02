import {
  GAME_REPORT_LIMITS,
  GAME_RESULT_TYPES,
  type GameReportPlayer,
  type GameReportResponse,
  type GameReportRosterResponse,
  type SaveGameReportDraftRequest,
} from '@baseball-tournaments/contracts/baseball';
import { textLength } from '@baseball-tournaments/contracts/core';

/** One checked player: its side and the number as written on the sheet (`''`: none). */
export interface CheckedParticipant {
  readonly teamEntryId: string;
  readonly sheetNumber: string;
}

/** What the capture form edits. `innings` is the text of its field; `winnerEntryId` is `''` until chosen. */
export interface CaptureFormValues {
  readonly homeRuns: number;
  readonly awayRuns: number;
  readonly innings: string;
  readonly winnerEntryId: string;
  /** The checked players by roster entry id, in the order they were checked. */
  readonly checked: Readonly<Record<string, CheckedParticipant>>;
}

/** The two sides of the game, by team entry. */
export interface CaptureSides {
  readonly homeEntryId: string;
  readonly awayEntryId: string;
}

/** What the form refuses before sending, each shown next to its field. */
export interface CaptureFormProblems {
  readonly innings?: true;
  readonly tie?: true;
  readonly home?: true;
  readonly away?: true;
  /** Roster entry ids whose sheet number is too long. */
  readonly sheetNumbers?: readonly string[];
}

/** The form of a new capture: 0–0, no innings typed, nobody checked. */
export const EMPTY_CAPTURE_FORM: CaptureFormValues = {
  homeRuns: 0,
  awayRuns: 0,
  innings: '',
  winnerEntryId: '',
  checked: {},
};

/** The form filled with a saved report, or empty without one. */
export function captureFormValuesOf(report: GameReportResponse | null): CaptureFormValues {
  if (report === null) {
    return EMPTY_CAPTURE_FORM;
  }
  const { result } = report;
  return {
    homeRuns: result.homeRuns,
    awayRuns: result.awayRuns,
    innings: String(result.inningsPlayed),
    winnerEntryId: result.tiebreak?.winnerEntryId ?? '',
    checked: Object.fromEntries(
      report.participants.map(({ rosterEntryId, teamEntryId, sheetNumber }) => [
        rosterEntryId,
        { teamEntryId, sheetNumber: sheetNumber ?? '' },
      ]),
    ),
  };
}

/** Runs kept within `GAME_REPORT_LIMITS.runs`. */
export function clampRuns(runs: number): number {
  const { min, max } = GAME_REPORT_LIMITS.runs;
  return Math.min(max, Math.max(min, Math.trunc(runs)));
}

/** The innings typed, as a whole number within the limits, or `null`. */
export function inningsOf(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const innings = Number(trimmed);
  const { min, max } = GAME_REPORT_LIMITS.innings;
  return innings >= min && innings <= max ? innings : null;
}

/** Whether the runs are equal, so the form asks who won the coin toss. */
export function isTied(values: Pick<CaptureFormValues, 'homeRuns' | 'awayRuns'>): boolean {
  return values.homeRuns === values.awayRuns;
}

/** Checks or unchecks a player of a side. */
export function toggleParticipant(
  values: CaptureFormValues,
  rosterEntryId: string,
  teamEntryId: string,
  checked: boolean,
): CaptureFormValues {
  const { [rosterEntryId]: current, ...rest } = values.checked;
  if (!checked) {
    return { ...values, checked: rest };
  }
  return { ...values, checked: { ...rest, [rosterEntryId]: current ?? { teamEntryId, sheetNumber: '' } } };
}

/** Changes the sheet number of a checked player; an unchecked one is left alone. */
export function changeSheetNumber(values: CaptureFormValues, rosterEntryId: string, text: string): CaptureFormValues {
  const current = values.checked[rosterEntryId];
  if (current === undefined) {
    return values;
  }
  return { ...values, checked: { ...values.checked, [rosterEntryId]: { ...current, sheetNumber: text } } };
}

/** The rules the form checks before sending (the API checks them again). */
export function checkCaptureForm(values: CaptureFormValues, sides: CaptureSides): CaptureFormProblems {
  const participants = Object.entries(values.checked);
  const ofSide = (entryId: string): boolean => participants.some(([, { teamEntryId }]) => teamEntryId === entryId);
  const longSheets = participants
    .filter(([, { sheetNumber }]) => textLength(sheetNumber.trim()) > GAME_REPORT_LIMITS.sheetNumber.maxLength)
    .map(([rosterEntryId]) => rosterEntryId);
  const winnerIsSide = values.winnerEntryId === sides.homeEntryId || values.winnerEntryId === sides.awayEntryId;
  return {
    ...(inningsOf(values.innings) === null ? { innings: true } : {}),
    ...(isTied(values) && !winnerIsSide ? { tie: true } : {}),
    ...(ofSide(sides.homeEntryId) ? {} : { home: true }),
    ...(ofSide(sides.awayEntryId) ? {} : { away: true }),
    ...(longSheets.length > 0 ? { sheetNumbers: longSheets } : {}),
  };
}

export function hasCaptureProblems(problems: CaptureFormProblems): boolean {
  return Object.keys(problems).length > 0;
}

/**
 * The body of a save: the score, the innings, the coin toss only on a tie, and the checked players, home
 * first, each with its trimmed sheet number when it has one. `revision` is the draft's, absent before the
 * first save. Call it only without problems.
 */
export function toDraftRequest(
  values: CaptureFormValues,
  sides: CaptureSides,
  revision: number | undefined,
): SaveGameReportDraftRequest {
  const innings = inningsOf(values.innings);
  if (innings === null) {
    throw new Error('toDraftRequest needs a valid number of innings');
  }
  const participants = Object.entries(values.checked).map(([rosterEntryId, { teamEntryId, sheetNumber }]) => {
    const trimmed = sheetNumber.trim();
    return { teamEntryId, rosterEntryId, ...(trimmed === '' ? {} : { sheetNumber: trimmed }) };
  });
  const homeFirst = [
    ...participants.filter(({ teamEntryId }) => teamEntryId === sides.homeEntryId),
    ...participants.filter(({ teamEntryId }) => teamEntryId !== sides.homeEntryId),
  ];
  return {
    ...(revision === undefined ? {} : { revision }),
    result: {
      homeRuns: values.homeRuns,
      awayRuns: values.awayRuns,
      inningsPlayed: innings,
      type: GAME_RESULT_TYPES.REGULAR,
      ...(isTied(values) ? { tiebreak: { method: 'coinToss', winnerEntryId: values.winnerEntryId } } : {}),
    },
    participants: homeFirst,
  };
}

/** A player the picker shows: from the roster, or a saved participant that is no longer on it (`stale`). */
export interface PickerPlayer {
  readonly rosterEntryId: string;
  readonly number: number;
  readonly player: GameReportPlayer | null;
  readonly stale: boolean;
}

/**
 * The players of one side the picker shows: the roster entries that may play, then the saved
 * participants of that side that are no longer among them (released before the game, rejected...), so
 * the scorer sees them checked and removes them.
 */
export function pickerPlayersOf(
  roster: GameReportRosterResponse,
  report: GameReportResponse | null,
  entryId: string,
): PickerPlayer[] {
  const side = roster.home.entryId === entryId ? roster.home : roster.away;
  const onRoster = new Set(side.players.map(({ rosterEntryId }) => rosterEntryId));
  const stale = (report?.participants ?? []).filter(
    ({ teamEntryId, rosterEntryId }) => teamEntryId === entryId && !onRoster.has(rosterEntryId),
  );
  return [
    ...side.players.map(({ rosterEntryId, number, player }) => ({ rosterEntryId, number, player, stale: false })),
    ...stale.map(({ rosterEntryId, number, player }) => ({ rosterEntryId, number, player, stale: true })),
  ];
}

/** What a summary of a result shows: the runs, the innings, the coin-toss winner on a tie, the players per team. */
export interface ReportSummaryValues {
  readonly homeRuns: number;
  readonly awayRuns: number;
  readonly innings: number;
  /** The team entry that won the coin toss; absent when the runs differ. */
  readonly coinTossWinnerEntryId?: string;
  readonly homeCount: number;
  readonly awayCount: number;
}

/** The summary of a saved report (`homeEntryId`: the home side, to count its players). */
export function summaryOfReport(report: GameReportResponse, homeEntryId: string): ReportSummaryValues {
  const { result, participants } = report;
  const homeCount = participants.filter(({ teamEntryId }) => teamEntryId === homeEntryId).length;
  return {
    homeRuns: result.homeRuns,
    awayRuns: result.awayRuns,
    innings: result.inningsPlayed,
    ...(result.tiebreak === undefined ? {} : { coinTossWinnerEntryId: result.tiebreak.winnerEntryId }),
    homeCount,
    awayCount: participants.length - homeCount,
  };
}

/** The summary of the form as it was saved (call it only without problems). */
export function summaryOfValues(values: CaptureFormValues, sides: CaptureSides): ReportSummaryValues {
  const innings = inningsOf(values.innings);
  if (innings === null) {
    throw new Error('summaryOfValues needs a valid number of innings');
  }
  const checked = Object.values(values.checked);
  const homeCount = checked.filter(({ teamEntryId }) => teamEntryId === sides.homeEntryId).length;
  return {
    homeRuns: values.homeRuns,
    awayRuns: values.awayRuns,
    innings,
    ...(isTied(values) ? { coinTossWinnerEntryId: values.winnerEntryId } : {}),
    homeCount,
    awayCount: checked.length - homeCount,
  };
}

/**
 * Whether two states of the form send the same draft: the same score, innings text, winner on a tie, and the same players with the same trimmed sheet numbers, in any order.
 */
export function sameCaptureValues(a: CaptureFormValues, b: CaptureFormValues): boolean {
  const players = (values: CaptureFormValues): string =>
    JSON.stringify(
      Object.entries(values.checked)
        .map(([rosterEntryId, { teamEntryId, sheetNumber }]) => [rosterEntryId, teamEntryId, sheetNumber.trim()])
        .sort(([left = ''], [right = '']) => left.localeCompare(right)),
    );
  return (
    a.homeRuns === b.homeRuns &&
    a.awayRuns === b.awayRuns &&
    a.innings.trim() === b.innings.trim() &&
    (!isTied(a) || a.winnerEntryId === b.winnerEntryId) &&
    players(a) === players(b)
  );
}
