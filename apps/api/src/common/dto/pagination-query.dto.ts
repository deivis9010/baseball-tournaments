import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, Max, Min } from 'class-validator';

export const DEFAULT_PAGE = 1;
export const DEFAULT_PAGE_LIMIT = 20;
export const MAX_PAGE_LIMIT = 100;

/**
 * `?page&limit` of every list endpoint (`docs/standards/api-design.md`). Use it as, or extend it in,
 * the query DTO: `@Query() query: PaginationQueryDto`.
 *
 * Query values arrive as strings; `@Type(() => Number)` converts them when the global ValidationPipe
 * transforms the query, so `'2'` becomes `2` while `'abc'`, `'1.5'` or a repeated key fail `isInt`.
 * A missing key keeps the default of the property.
 */
export class PaginationQueryDto {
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
