import { curpBirthDate } from './curp.js';
import { isUnderAge } from './dates.js';

/** Age from which a person may give their own CURP; a younger one needs a guardian's consent (not built). */
export const CURP_ADULT_AGE = 18;

/**
 * Whether the person of a valid, normalized CURP is a minor on `today` (`YYYY-MM-DD` in the league's
 * time zone, see `leagueToday`). A minor's CURP is rejected (`PLAYER_CURP_MINOR`) and not stored.
 */
export function isCurpOfMinor(curp: string, today: string): boolean {
  return isUnderAge(curpBirthDate(curp), CURP_ADULT_AGE, today);
}

/**
 * What the API tells the board about a player's CURP. The full CURP is never returned, not even right
 * after saving it. Without one, `hasCurp` is `false` and the other fields are absent.
 */
export interface PlayerIdentityResponse {
  readonly hasCurp: boolean;
  /** Only the last four characters visible (`maskCurp`). */
  readonly curpMasked?: string;
  /** Version of the privacy notice accepted with this CURP; it may be older than the current one. */
  readonly noticeVersion?: string;
  /** ISO 8601 instant in UTC. */
  readonly noticeAcceptedAt?: string;
}

/** Body of `PUT .../players/:id/identity` (board): the CURP and the acceptance of the privacy notice. */
export interface SetPlayerIdentityRequest {
  /** As typed: the API normalizes it (`normalizeCurp`). */
  readonly curp: string;
  /** The version shown to the person; anything but `CURP_NOTICE_VERSION` is rejected. */
  readonly noticeVersion: string;
  readonly noticeAccepted: true;
  /** Must be `true` to correct a CURP already stored; without it the API answers 409. */
  readonly replace?: boolean;
}
