/*
 * Request and response shapes of the league's category catalog (Aluminum, Wood, Infantil...).
 * Categories are data each league manages, not a fixed list. A category referenced by a tournament is
 * deactivated (`active: false`) instead of deleted.
 */

/** Text limits shared by the API DTOs and the web forms; lengths count characters after trimming. */
export const CATEGORY_LIMITS = {
  name: { minLength: 1, maxLength: 60 },
  description: { maxLength: 300 },
} as const;

/** A category as the API returns it, dates as ISO 8601 strings in UTC. */
export interface CategoryResponse {
  readonly id: string;
  readonly leagueId: string;
  /** Unique in the league. */
  readonly name: string;
  /** Unique in the league when present (`SLUG_PATTERN`); absent when the category has none. */
  readonly slug?: string;
  /** Absent when the category has no description (never `''` or `null`). */
  readonly description?: string;
  /** An inactive category cannot be used by new tournaments. */
  readonly active: boolean;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Body of the create category endpoint (board). New categories start active. */
export interface CreateCategoryRequest {
  readonly name: string;
  readonly slug?: string;
  readonly description?: string;
}

/** Body of the update category endpoint: any field of the create body plus `active`, at least one present. */
export type UpdateCategoryRequest = Partial<CreateCategoryRequest & { readonly active: boolean }>;
