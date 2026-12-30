import {
  type ListMyGamesQuery,
  MY_GAME_DEFAULT_STATUSES,
  MY_GAME_STATUSES,
  type MyGameStatus,
} from '@baseball-tournaments/contracts/baseball';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import type { MyGamesFilter } from '../games.types';

/**
 * `?page&limit&status` of "my games". Without `status` it lists `MY_GAME_DEFAULT_STATUSES` (scheduled,
 * returned, submitted); `published` only when asked. Any other value (`postponed`, `cancelled`, an
 * unknown one) → 400 VALIDATION_FAILED.
 */
export class ListMyGamesQueryDto extends PaginationQueryDto implements ListMyGamesQuery {
  @ApiPropertyOptional({
    enum: MY_GAME_STATUSES,
    description: 'Only the games with this status. Absent: `scheduled`, `returned` and `submitted`.',
  })
  @IsOptionalButNotNull()
  @IsIn(MY_GAME_STATUSES)
  readonly status?: MyGameStatus;
}

/** The repository filter of a validated query: the status asked, or the default ones. */
export function toMyGamesFilter(query: ListMyGamesQueryDto): MyGamesFilter {
  return { statuses: query.status === undefined ? [...MY_GAME_DEFAULT_STATUSES] : [query.status] };
}
