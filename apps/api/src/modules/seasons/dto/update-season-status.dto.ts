import { SEASON_STATUSES, type SeasonStatus, type UpdateStatusRequest } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

/**
 * Body of `PATCH /api/organizations/:organizationId/seasons/:id/status`. Any known status passes the
 * DTO; whether the season may move to it is a business rule (409 SEASON_STATUS_TRANSITION_INVALID).
 */
export class UpdateSeasonStatusDto implements UpdateStatusRequest<SeasonStatus> {
  @ApiProperty({ enum: Object.values(SEASON_STATUSES) })
  @IsIn(Object.values(SEASON_STATUSES))
  readonly status!: SeasonStatus;
}
