/** A point on the map, in decimal degrees. */
export interface GeoLocation {
  /** From -90 to 90. */
  readonly latitude: number;
  /** From -180 to 180. */
  readonly longitude: number;
}

/**
 * Limits shared by the API DTOs and the web forms: text lengths count characters after trimming;
 * coordinates are inclusive ranges in decimal degrees.
 */
export const VENUE_LIMITS = {
  name: { minLength: 1, maxLength: 80 },
  address: { maxLength: 200 },
  latitude: { min: -90, max: 90 },
  longitude: { min: -180, max: 180 },
} as const;

/** A venue (field where games are played) as the API returns it, dates as ISO 8601 strings in UTC. */
export interface VenueResponse {
  readonly id: string;
  readonly leagueId: string;
  readonly name: string;
  /** Absent when the venue has no address (never `''` or `null`). */
  readonly address?: string;
  readonly location?: GeoLocation;
  /** A venue is deactivated, never deleted. */
  readonly active: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Body of the create venue endpoint (board). New venues start active. */
export interface CreateVenueRequest {
  readonly name: string;
  readonly address?: string;
  readonly location?: GeoLocation;
}

/**
 * Body of the update venue endpoint: any field of the create body plus `active`, at least one present.
 * An empty `address` removes it, and so does `location: null` (both coordinates go together); `null`
 * is rejected for every other field.
 */
export interface UpdateVenueRequest {
  readonly name?: string;
  readonly address?: string;
  readonly location?: GeoLocation | null;
  readonly active?: boolean;
}
