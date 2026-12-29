import { GAME_STATUSES, type GameStatus, type ListGamesQuery } from '@baseball-tournaments/contracts/baseball';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import type { GameListFilter } from '../games.types';

/** `?page&limit&status` of the game list. Without `status` every game is listed. */
export class ListGamesQueryDto extends PaginationQueryDto implements ListGamesQuery {
  @ApiPropertyOptional({ enum: Object.values(GAME_STATUSES), description: 'Only the games with this status.' })
  @IsOptionalButNotNull()
  @IsIn(Object.values(GAME_STATUSES))
  readonly status?: GameStatus;
}

/** The repository filter of a validated query: only the filters present. */
export function toGameListFilter(query: ListGamesQueryDto): GameListFilter {
  return query.status === undefined ? {} : { status: query.status };
}
