/*
 * Plain types shared by the layers of the `umpires` module. They live apart from the repository so the
 * DTO mappers and the service depend on these shapes, not on the class that queries Mongo.
 */

/** An umpire as the rest of the app sees it: a plain object, ids as strings, no Mongoose types. */
export interface UmpireRecord {
  readonly id: string;
  /** The league (organization) the umpire belongs to; set on creation, never changed. */
  readonly leagueId: string;
  readonly name: string;
  readonly active: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Fields of a new umpire; it always starts active. */
export interface CreateUmpireInput {
  readonly name: string;
}

/** What the repository stores for a new umpire: the input plus the league from the route. */
export interface CreateUmpireData extends CreateUmpireInput {
  readonly leagueId: string;
}

/** Changes of an update: an absent key keeps the value. */
export interface UpdateUmpireInput {
  readonly name?: string;
  readonly active?: boolean;
}

/** Filter of the list: absent `active` lists every umpire. */
export interface UmpireListFilter {
  readonly active?: boolean;
}
