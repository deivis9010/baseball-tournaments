import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_LIMIT,
  MAX_PAGE_LIMIT,
  type PaginationQuery,
} from '@baseball-tournaments/contracts/core';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

/**
 * `?page&limit` of every list endpoint (`docs/standards/api-design.md`). Use it as, or extend it in,
 * the query DTO: `@Query() query: PaginationQueryDto`.
 *
 * Query values arrive as strings; `@Type(() => Number)` converts them when the global ValidationPipe
 * transforms the query, so `'2'` becomes `2` while `'abc'`, `'1.5'` or a repeated key fail `isInt`.
 * A missing key keeps the default of the property.
 *
 * The wire shape is `PaginationQuery` (both keys optional). The DTO implements `Required<...>`
 * because after the transformation both fields always hold a number (the value or the default),
 * and a `Required<PaginationQuery>` is still a valid `PaginationQuery`.
 */
export class PaginationQueryDto implements Required<PaginationQuery> {
  @ApiPropertyOptional({ type: 'integer', minimum: 1, default: DEFAULT_PAGE })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page: number = DEFAULT_PAGE;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: MAX_PAGE_LIMIT, default: DEFAULT_PAGE_LIMIT })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_PAGE_LIMIT)
  limit: number = DEFAULT_PAGE_LIMIT;
}
