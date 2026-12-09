/*
 * Request and response shapes of the reference `example` resource
 * (`/api/organizations/:organizationId/examples`), served only in development and test. Every example
 * belongs to one organization.
 */

/** An example as the API returns it: only public fields, dates as ISO 8601 strings in UTC. */
export interface ExampleResponse {
  readonly id: string;
  /** The organization the example belongs to (the one in the route). */
  readonly organizationId: string;
  readonly name: string;
  /** Absent when the example has no description (never `''` or `null`). */
  readonly description?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/**
 * Body of `POST /api/organizations/:organizationId/examples`. `name` and `description` are trimmed; a `name` of only spaces is
 * rejected. `description` may be omitted but not `null`; an empty one means "no description".
 */
export interface CreateExampleRequest {
  readonly name: string;
  readonly description?: string;
}

/**
 * Body of `PATCH /api/organizations/:organizationId/examples/:id`: the fields of `CreateExampleRequest`, all optional, at least one
 * present. `null` is rejected; an empty (after trim) `description` removes it.
 */
export type UpdateExampleRequest = Partial<CreateExampleRequest>;
