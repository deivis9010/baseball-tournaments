/** Body of every paginated list: one page of `items` plus what the UI needs to page through them. */
export interface PaginatedResponse<T> {
  readonly items: T[];
  /** Number of items that match the query across all pages. */
  readonly total: number;
  /** 1-based page number of `items`. */
  readonly page: number;
  /** Page size requested (`items` may be shorter on the last page). */
  readonly limit: number;
}
