import type { TeamResponse } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import type { TeamRecord } from '../teams.types';
import { TeamColorsDto } from './team-colors.dto';

/** OpenAPI description of `TeamResponse`: only public fields, dates as ISO 8601 strings in UTC. */
export class TeamResponseDto implements TeamResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70', description: 'The organization (league).' })
  readonly leagueId!: string;

  @ApiProperty()
  readonly name!: string;

  @ApiProperty({ example: 'fake-lions' })
  readonly slug!: string;

  @ApiProperty({ type: TeamColorsDto, description: 'Lowercase `#rrggbb`; `secondary` absent when none.' })
  readonly colors!: TeamColorsDto;

  @ApiProperty()
  readonly active!: boolean;

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/** Builds the response field by field, so a field added to the record is not exposed by accident. */
export function toTeamResponse(record: TeamRecord): TeamResponse {
  const { colors } = record;
  return {
    id: record.id,
    leagueId: record.leagueId,
    name: record.name,
    slug: record.slug,
    colors: {
      primary: colors.primary,
      ...(colors.secondary === undefined ? {} : { secondary: colors.secondary }),
    },
    active: record.active,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
