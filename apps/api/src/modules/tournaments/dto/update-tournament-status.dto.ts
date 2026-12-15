import {
  TOURNAMENT_STATUSES,
  type TournamentStatus,
  type UpdateStatusRequest,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { IsIn } from 'class-validator';

/**
 * Body of `PATCH /api/organizations/:organizationId/tournaments/:id/status`. Any known status passes
 * the DTO; whether the tournament may move to it is a business rule (409
 * TOURNAMENT_STATUS_TRANSITION_INVALID).
 */
export class UpdateTournamentStatusDto implements UpdateStatusRequest<TournamentStatus> {
  @ApiProperty({ enum: Object.values(TOURNAMENT_STATUSES) })
  @IsIn(Object.values(TOURNAMENT_STATUSES))
  readonly status!: TournamentStatus;
}
