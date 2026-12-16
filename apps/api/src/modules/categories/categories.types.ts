/*
 * Plain types shared by the layers of the `categories` module. They live apart from the repository so
 * the DTO mappers and the service depend on these shapes, not on the class that queries Mongo.
 */

/** A category as the rest of the app sees it: a plain object, ids as strings, no Mongoose types. */
export interface CategoryRecord {
  readonly id: string;
  /** The league (organization) the category belongs to; set on creation, never changed. */
  readonly leagueId: string;
  readonly name: string;
  /** Absent when the category has no slug. */
  readonly slug?: string;
  /** Absent when the category has no description (never `''` or `null`). */
  readonly description?: string;
  readonly active: boolean;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Fields of a new category; it always starts active. Absent optional fields mean "none". */
export interface CreateCategoryInput {
  readonly name: string;
  readonly slug?: string;
  readonly description?: string;
}

/** What the repository stores for a new category: the input plus the league from the route. */
export interface CreateCategoryData extends CreateCategoryInput {
  readonly leagueId: string;
}

/**
 * Changes of an update. Each key has three states: absent keeps the value, a value sets it, and
 * `null` (only `slug` and `description`) removes the field. The DTO mapper turns an empty (trimmed)
 * string into `null`; the HTTP body itself rejects `null`.
 */
export interface UpdateCategoryInput {
  readonly name?: string;
  readonly slug?: string | null;
  readonly description?: string | null;
  readonly active?: boolean;
}

/** Filter of the list: absent `active` lists every category. */
export interface CategoryListFilter {
  readonly active?: boolean;
}
