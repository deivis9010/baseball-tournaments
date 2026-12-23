import {
  CURP_NOTICE_VERSION,
  isValidRosterNumber,
  normalizeCurp,
  type PlayerPosition,
  type ProposeRosterEntryRequest,
} from '@baseball-tournaments/contracts/baseball';

import type { TranslationKey } from '../../core/i18n/types';
import { checkCurpForm } from '../players/curp-form';
import { checkPlayerForm, type PlayerFormProblems } from '../players/player-form';

/** Who is proposed: a player of the league chosen from a search, or a new one. */
export type ProposeMode = 'existing' | 'new';

/** Values of the propose form, as typed. The CURP lives only in the state of the form. */
export interface ProposeFormValues {
  readonly mode: ProposeMode;
  /** The chosen player of the league (`existing`); empty until one is chosen. */
  readonly playerId: string;
  readonly firstName: string;
  readonly lastName: string;
  /** Optional; empty means "no CURP". */
  readonly curp: string;
  readonly noticeAccepted: boolean;
  /** As typed, so an empty box is not a 0. */
  readonly number: string;
  readonly positions: readonly PlayerPosition[];
}

export const EMPTY_PROPOSE_FORM: ProposeFormValues = {
  mode: 'existing',
  playerId: '',
  firstName: '',
  lastName: '',
  curp: '',
  noticeAccepted: false,
  number: '',
  positions: [],
};

/** What is wrong with each part of the form. The names use the problems of the player form. */
export interface ProposeFormProblems {
  readonly player?: TranslationKey;
  readonly names?: PlayerFormProblems;
  readonly curp?: TranslationKey;
  readonly notice?: TranslationKey;
  readonly number?: TranslationKey;
}

/** Fields in the order they are shown, so the first one with a problem gets the focus. */
export const PROPOSE_FIELDS = ['player', 'firstName', 'lastName', 'curp', 'notice', 'number'] as const;

export type ProposeField = (typeof PROPOSE_FIELDS)[number];

/** The team number of a typed text: one or two digits from 0 to 99, otherwise `undefined`. */
export function parseRosterNumber(typed: string): number | undefined {
  const text = typed.trim();
  if (!/^\d{1,2}$/.test(text)) {
    return undefined;
  }
  const value = Number(text);
  return isValidRosterNumber(value) ? value : undefined;
}

/**
 * Checks the form before sending, with the rules of the contracts. `today` is the date in the league
 * (`leagueToday`). The notice is only required with a CURP. Only a convenience: the API checks it all.
 */
export function checkProposeForm(values: ProposeFormValues, today: string): ProposeFormProblems {
  let problems: ProposeFormProblems = {};
  if (values.mode === 'existing' && values.playerId === '') {
    problems = { ...problems, player: 'rosters.form.problems.player' };
  }
  if (values.mode === 'new') {
    const names = checkPlayerForm({ firstName: values.firstName, lastName: values.lastName, bats: '', throws: '' });
    if (Object.keys(names).length > 0) {
      problems = { ...problems, names };
    }
    if (values.curp.trim() !== '') {
      const curp = checkCurpForm({ curp: values.curp, noticeAccepted: values.noticeAccepted }, today);
      problems = { ...problems, ...curp };
    }
  }
  if (parseRosterNumber(values.number) === undefined) {
    problems = { ...problems, number: 'rosters.form.problems.number' };
  }
  return problems;
}

/** The first field with a problem, or `undefined` when the form may be sent. */
export function firstProposeProblem(problems: ProposeFormProblems): ProposeField | undefined {
  return PROPOSE_FIELDS.find((field) => {
    if (field === 'firstName' || field === 'lastName') {
      return problems.names?.[field] !== undefined;
    }
    return problems[field] !== undefined;
  });
}

/** Body of the request of a checked form: names trimmed, the CURP normalized and sent only when typed. */
export function toProposeRequest(values: ProposeFormValues): ProposeRosterEntryRequest {
  const number = parseRosterNumber(values.number) ?? -1;
  const positions = [...values.positions];
  if (values.mode === 'existing') {
    return { playerId: values.playerId, number, positions };
  }
  const curp = normalizeCurp(values.curp);
  return {
    newPlayer: {
      firstName: values.firstName.trim(),
      lastName: values.lastName.trim(),
      ...(curp === '' ? {} : { curp, noticeVersion: CURP_NOTICE_VERSION, noticeAccepted: true }),
    },
    number,
    positions,
  };
}
