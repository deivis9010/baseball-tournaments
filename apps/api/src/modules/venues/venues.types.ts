import type { GeoLocation } from '@baseball-tournaments/contracts/baseball';

/*
 * Plain types shared by the layers of the `venues` module. They live apart from the repository so the
 * DTO mappers and the service depend on these shapes, not on the class that queries Mongo.
 */

/** A venue as the rest of the app sees it: a plain object, ids as strings, no Mongoose types. */
export interface VenueRecord {
  readonly id: string;
  /** The league (organization) the venue belongs to; set on creation, never changed. */
  readonly leagueId: string;
  readonly name: string;
  /** Absent when the venue has no address (never `''` or `null`). */
  readonly address?: string;
  /** Absent when the venue has no location; when present it has both coordinates. */
  readonly location?: GeoLocation;
  readonly active: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Fields of a new venue; it always starts active. Absent optional fields mean "none". */
export interface CreateVenueInput {
  readonly name: string;
  readonly address?: string;
  readonly location?: GeoLocation;
}

/** What the repository stores for a new venue: the input plus the league from the route. */
export interface CreateVenueData extends CreateVenueInput {
  readonly leagueId: string;
}

/**
 * Changes of an update. Each key has three states: absent keeps the value, a value sets it, and
 * `null` (only `address` and `location`) removes the field. The DTO mapper turns an empty (trimmed)
 * address into `null`; `location: null` comes from the body itself.
 */
export interface UpdateVenueInput {
  readonly name?: string;
  readonly address?: string | null;
  readonly location?: GeoLocation | null;
  readonly active?: boolean;
}

/** Filter of the list: absent `active` lists every venue. */
export interface VenueListFilter {
  readonly active?: boolean;
}
