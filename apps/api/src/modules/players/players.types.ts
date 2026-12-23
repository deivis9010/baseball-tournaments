import type { Handedness } from '@baseball-tournaments/contracts/baseball';

/*
 * Plain types shared by the layers of the `players` module. They live apart from the repository so the
 * DTO mappers and the service depend on these shapes, not on the class that queries Mongo.
 */

/** `revision` of a new player. */
export const FIRST_PLAYER_REVISION = 1;

/**
 * A player as the rest of the app sees it: a plain object, ids as strings, no Mongoose types and no
 * `normalizedName` (only the queries use it).
 */
export interface PlayerRecord {
  readonly id: string;
  /** The league (organization) the player belongs to; set on creation, never changed. */
  readonly leagueId: string;
  readonly firstName: string;
  readonly lastName: string;
  /** Absent when unknown (never `''` or `null`). */
  readonly bats?: Handedness;
  /** Absent when unknown (never `''` or `null`). */
  readonly throws?: Handedness;
  /** Starts at 1 and grows by one with every change. */
  readonly revision: number;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Fields of a new player. Absent optional fields mean "unknown". */
export interface CreatePlayerInput {
  readonly firstName: string;
  readonly lastName: string;
  readonly bats?: Handedness;
  readonly throws?: Handedness;
}

/** What the repository stores for a new player: the input, the league of the route and the search name. */
export interface CreatePlayerData extends CreatePlayerInput {
  readonly leagueId: string;
  readonly normalizedName: string;
}

/**
 * Changed fields of an update. Each key has three states: absent keeps the value, a value sets it, and
 * `null` (only `bats` and `throws`) removes the field. The DTO mapper turns an empty text into `null`.
 */
export interface PlayerChanges {
  readonly firstName?: string;
  readonly lastName?: string;
  readonly bats?: Handedness | null;
  readonly throws?: Handedness | null;
}

/** An update: the changes and the revision of the player they are based on. */
export interface UpdatePlayerInput {
  readonly revision: number;
  readonly changes: PlayerChanges;
}

/** What the repository writes for an update: the changes, plus the search name when a name changed. */
export interface UpdatePlayerData extends PlayerChanges {
  readonly normalizedName?: string;
}

/** Filter of the list: only the players whose name contains the text; absent lists every player. */
export interface PlayerListFilter {
  readonly search?: string;
}
