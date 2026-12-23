import {
  CURP_NOTICE_VERSION,
  isCurpOfMinor,
  isValidCurp,
  normalizeCurp,
  type SetPlayerIdentityRequest,
} from '@baseball-tournaments/contracts/baseball';

import type { TranslationKey } from '../../core/i18n/types';

/** Values of the CURP form, as typed. They live only in the state of the form. */
export interface CurpFormValues {
  readonly curp: string;
  readonly noticeAccepted: boolean;
}

/** Always the start of the form, also to correct a CURP: the stored one is never sent to the browser. */
export const EMPTY_CURP_FORM: CurpFormValues = { curp: '', noticeAccepted: false };

/** The text of what is wrong with each field. Rules the API also checks use the text of its code. */
export interface CurpFormProblems {
  readonly curp?: TranslationKey;
  readonly notice?: TranslationKey;
}

/**
 * What is wrong with a typed CURP as such (empty or not a CURP), with the rules of the contracts; the
 * search by CURP uses it alone. Only a convenience: the API checks it again.
 */
export function checkTypedCurp(typed: string): TranslationKey | undefined {
  const curp = normalizeCurp(typed);
  if (curp === '') {
    return 'players.identity.form.problems.required';
  }
  return isValidCurp(curp) ? undefined : 'baseballErrors.PLAYER_CURP_INVALID';
}

function curpProblem(typed: string, today: string): TranslationKey | undefined {
  const problem = checkTypedCurp(typed);
  if (problem !== undefined) {
    return problem;
  }
  return isCurpOfMinor(normalizeCurp(typed), today) ? 'baseballErrors.PLAYER_CURP_MINOR' : undefined;
}

/**
 * Checks the CURP and the notice before sending, with the rules of the contracts. `today` is the date in
 * the league (`leagueToday`). Only a convenience: the API checks everything again with its own clock.
 */
export function checkCurpForm(values: CurpFormValues, today: string): CurpFormProblems {
  const curp = curpProblem(values.curp, today);
  return {
    ...(curp === undefined ? {} : { curp }),
    ...(values.noticeAccepted ? {} : { notice: 'players.identity.form.problems.notice' }),
  };
}

/** Body of the request of a checked form. The version is the one of the text this app shows. */
export function toSetPlayerIdentityRequest(values: CurpFormValues, replace: boolean): SetPlayerIdentityRequest {
  return {
    curp: normalizeCurp(values.curp),
    noticeVersion: CURP_NOTICE_VERSION,
    noticeAccepted: true,
    ...(replace ? { replace } : {}),
  };
}
