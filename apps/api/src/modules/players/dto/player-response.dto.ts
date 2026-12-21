import { HANDEDNESS, type Handedness, type PlayerResponse } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import type { PlayerRecord } from '../players.types';

/** OpenAPI description of `PlayerResponse`: only public fields, dates as ISO 8601 strings in UTC. */
export class PlayerResponseDto implements PlayerResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70', description: 'The organization (league).' })
  readonly leagueId!: string;

  @ApiProperty()
  readonly firstName!: string;

  @ApiProperty()
  readonly lastName!: string;

  @ApiPropertyOptional({ enum: Object.values(HANDEDNESS), description: 'Absent when unknown.' })
  readonly bats?: Handedness;

  @ApiPropertyOptional({ enum: Object.values(HANDEDNESS), description: 'Absent when unknown.' })
  readonly throws?: Handedness;

  @ApiProperty({ type: 'integer', description: 'Send it back when updating the player.' })
  readonly revision!: number;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/** Builds the response field by field, so a field added to the record is not exposed by accident. */
export function toPlayerResponse(record: PlayerRecord): PlayerResponse {
  return {
    id: record.id,
    leagueId: record.leagueId,
    firstName: record.firstName,
    lastName: record.lastName,
    ...(record.bats === undefined ? {} : { bats: record.bats }),
    ...(record.throws === undefined ? {} : { throws: record.throws }),
    revision: record.revision,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
