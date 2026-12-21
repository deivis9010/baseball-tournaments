/**
 * Side a player bats from or throws with. Stable lowercase values: they are stored, so a value is never
 * renamed. `switch` is a player who uses both sides.
 */
export const HANDEDNESS = {
  RIGHT: 'right',
  LEFT: 'left',
  SWITCH: 'switch',
} as const;

export type Handedness = (typeof HANDEDNESS)[keyof typeof HANDEDNESS];

/**
 * Text limits shared by the API DTOs and the web forms; lengths count characters after trimming. The
 * search text may hold the longest full name: both names and the space between them.
 */
export const PLAYER_LIMITS = {
  firstName: { minLength: 1, maxLength: 80 },
  lastName: { minLength: 1, maxLength: 80 },
  search: { maxLength: 161 },
} as const;

/**
 * A player (the person, recognized across the league) as the API returns it, dates as ISO 8601 strings
 * in UTC. Two players may share a name. It never carries a CURP: identities live apart.
 */
export interface PlayerResponse {
  readonly id: string;
  readonly leagueId: string;
  readonly firstName: string;
  readonly lastName: string;
  /** Absent when unknown (never `''` or `null`). */
  readonly bats?: Handedness;
  /** Absent when unknown (never `''` or `null`). */
  readonly throws?: Handedness;
  /** Grows by one with every change; an update sends back the one it read. */
  readonly revision: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Body of the create player endpoint (board). An empty `bats` or `throws` means unknown. */
export interface CreatePlayerRequest {
  readonly firstName: string;
  readonly lastName: string;
  readonly bats?: Handedness | '';
  readonly throws?: Handedness | '';
}

/**
 * Body of the update player endpoint: the `revision` the change is based on (an older one is rejected
 * with `PLAYER_REVISION_CONFLICT`) and any field of the create body, at least one present. An empty
 * `bats` or `throws` removes it.
 */
export interface UpdatePlayerRequest extends Partial<CreatePlayerRequest> {
  readonly revision: number;
}

/** Filter of the player list, next to the pagination: every word of `q` must appear in the name. */
export interface PlayerListQuery {
  readonly q?: string;
}
