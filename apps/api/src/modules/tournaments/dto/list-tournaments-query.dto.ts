import { TOURNAMENT_STATUSES, type TournamentStatus } from '@baseball-tournaments/contracts/baseball';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsMongoId } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import type { TournamentListFilter } from '../tournaments.types';

/** `?page&limit&seasonId&categoryId&status` of the tournament list. Each absent filter lists every value. */
export class ListTournamentsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Only the tournaments of this season (ObjectId).' })
  @IsOptionalButNotNull()
  @IsMongoId()
  readonly seasonId?: string;

  @ApiPropertyOptional({ description: 'Only the tournaments of this category (ObjectId).' })
  @IsOptionalButNotNull()
  @IsMongoId()
  readonly categoryId?: string;

  @ApiPropertyOptional({
    enum: Object.values(TOURNAMENT_STATUSES),
    description: 'Only the tournaments with this status.',
  })
  @IsOptionalButNotNull()
  @IsIn(Object.values(TOURNAMENT_STATUSES))
  readonly status?: TournamentStatus;
}

/** The repository filter of a validated query: only the filters present. */
export function toTournamentListFilter(query: ListTournamentsQueryDto): TournamentListFilter {
  return {
    ...(query.seasonId === undefined ? {} : { seasonId: query.seasonId }),
    ...(query.categoryId === undefined ? {} : { categoryId: query.categoryId }),
    ...(query.status === undefined ? {} : { status: query.status }),
  };
}
