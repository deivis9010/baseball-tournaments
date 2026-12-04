/** Which page a repository list returns (1-based `page`, already validated by `PaginationQueryDto`). */
export interface PageRequest {
  readonly page: number;
  readonly limit: number;
}

/** One page of a repository list; the service adds `page` and `limit` to build the contract `PaginatedResponse`. */
export interface Page<T> {
  readonly items: T[];
  /** Number of documents that match the query across all pages. */
  readonly total: number;
}

/** Documents to skip to reach `page`. */
export function skipFor({ page, limit }: PageRequest): number {
  return (page - 1) * limit;
}
