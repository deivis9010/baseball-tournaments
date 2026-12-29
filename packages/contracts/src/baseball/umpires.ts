/**
 * Limits shared by the API DTOs and the web forms: text lengths count characters after trimming. An
 * umpire is only a name in the league's catalog: no account, no contact data and no position (umpires
 * rotate between games).
 */
export const UMPIRE_LIMITS = {
  name: { minLength: 1, maxLength: 80 },
} as const;

/** An umpire of the league's catalog as the API returns it, dates as ISO 8601 strings in UTC. */
export interface UmpireResponse {
  readonly id: string;
  readonly leagueId: string;
  readonly name: string;
  /** An umpire is deactivated, never deleted. */
  readonly active: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Body of the create umpire endpoint (board). New umpires start active. */
export interface CreateUmpireRequest {
  readonly name: string;
}

/** Body of the update umpire endpoint: `name` and/or `active`, at least one present; `null` is rejected. */
export interface UpdateUmpireRequest {
  readonly name?: string;
  readonly active?: boolean;
}
