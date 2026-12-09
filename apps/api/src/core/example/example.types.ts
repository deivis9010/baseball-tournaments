/*
 * Plain types shared by the layers of the `example` module. They live apart from the repository so
 * the DTO mappers and the service depend on these shapes, not on the class that queries Mongo.
 */

/** An example as the rest of the app sees it: a plain object, `id` as a string, no Mongoose types. */
export interface ExampleRecord {
  readonly id: string;
  /** The organization the example belongs to; set on creation, never changed. */
  readonly organizationId: string;
  readonly name: string;
  /** Absent when the example has no description (never `''` or `null`). */
  readonly description?: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

/** Fields of a new example. An absent `description` means "no description"; `''` is never passed. */
export interface CreateExampleInput {
  readonly name: string;
  readonly description?: string;
}

/** What the repository stores for a new example: the input plus the organization from the route. */
export interface CreateExampleData extends CreateExampleInput {
  readonly organizationId: string;
}

/**
 * Changes of an update. Each key has three states:
 * - absent: keep the current value;
 * - a value: set it;
 * - `null` (only for optional fields such as `description`): remove the field (`$unset`), so the
 *   record and the response omit it.
 *
 * `null` is a value of this internal type only: the HTTP body still rejects `null`
 * (`@IsOptionalButNotNull`), and the DTO mapper turns an empty (trimmed) string into `null`.
 */
export interface UpdateExampleInput {
  readonly name?: string;
  readonly description?: string | null;
}
