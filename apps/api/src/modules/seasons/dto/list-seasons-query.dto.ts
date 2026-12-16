import { SEASON_STATUSES, type SeasonStatus } from '@baseball-tournaments/contracts/baseball';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';

/** `?page&limit&status` of the season list. Without `status` every season is listed. */
export class ListSeasonsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: Object.values(SEASON_STATUSES), description: 'Only the seasons with this status.' })
  @IsOptionalButNotNull()
  @IsIn(Object.values(SEASON_STATUSES))
  readonly status?: SeasonStatus;
}
