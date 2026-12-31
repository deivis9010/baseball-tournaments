/*
 * Plain types shared by the layers of the `appearances` module. They live apart from the repository so
 * the service and its callers depend on these shapes, not on the class that queries Mongo.
 */

/**
 * How a player got an appearance. `scoresheet`: on the participants of a published game. Only grows:
 * `forfeitCredit` (the rest of the roster of a team that showed up to a forfeit) is planned. Stored.
 */
export const APPEARANCE_TYPES = { SCORESHEET: 'scoresheet' } as const;

export type AppearanceType = (typeof APPEARANCE_TYPES)[keyof typeof APPEARANCE_TYPES];

/** What a publication writes for one participant: ids in lowercase, the league date of the game. */
export interface AppearanceData {
  readonly leagueId: string;
  readonly tournamentId: string;
  readonly gameId: string;
  /** The approved version of the report the appearance comes from. */
  readonly reportId: string;
  readonly teamEntryId: string;
  readonly rosterEntryId: string;
  readonly playerId: string;
  /** The team number of the roster entry at the time of the game. */
  readonly number: number;
  readonly type: AppearanceType;
  /** League date of the game, `YYYY-MM-DD`. */
  readonly gameDate: string;
}
