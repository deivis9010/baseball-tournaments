import type { CreateTeamEntryRequest } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { IsMongoId } from 'class-validator';
import type { CreateTeamEntryInput } from '../team-entries.types';

/**
 * Body of `POST /api/organizations/:organizationId/tournaments/:tournamentId/team-entries`: the team to
 * register. Whether it exists in the league and is active is a business rule of the service.
 */
export class CreateTeamEntryDto implements CreateTeamEntryRequest {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7e', description: 'ObjectId of an active team of the league.' })
  @IsMongoId()
  readonly teamId!: string;
}

/** The service input of a validated body. */
export function toCreateTeamEntryInput(dto: CreateTeamEntryDto): CreateTeamEntryInput {
  return { teamId: dto.teamId };
}
