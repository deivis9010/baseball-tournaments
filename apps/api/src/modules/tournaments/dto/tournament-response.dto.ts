import {
  DEFAULT_TOURNAMENT_SETTINGS,
  type SettingsChange,
  type Sport,
  SPORTS,
  TOURNAMENT_STATUSES,
  type TournamentResponse,
  type TournamentSettings,
  type TournamentStatus,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import type { TournamentRecord } from '../tournaments.types';

/** OpenAPI description of `TournamentResponse`: only public fields, instants as ISO 8601 strings in UTC. */
export class TournamentResponseDto implements TournamentResponse {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7b' })
  readonly id!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a70', description: 'The organization (league).' })
  readonly leagueId!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7c' })
  readonly seasonId!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7d' })
  readonly categoryId!: string;

  @ApiProperty()
  readonly name!: string;

  @ApiProperty()
  readonly slug!: string;

  @ApiProperty({ enum: Object.values(SPORTS) })
  readonly sport!: Sport;

  @ApiProperty({ enum: Object.values(TOURNAMENT_STATUSES) })
  readonly status!: TournamentStatus;

  @ApiProperty({ format: 'date', example: '2026-03-01' })
  readonly startsOn!: string;

  @ApiProperty({ format: 'date', example: '2026-07-31' })
  readonly endsOn!: string;

  @ApiProperty({
    type: 'object',
    additionalProperties: true,
    example: DEFAULT_TOURNAMENT_SETTINGS,
    description: 'TournamentSettings of the contracts.',
  })
  readonly settings!: TournamentSettings;

  @ApiProperty({
    type: 'array',
    items: { type: 'object', additionalProperties: true },
    description: 'SettingsChange items of the contracts, oldest first.',
  })
  readonly changeHistory!: readonly SettingsChange[];

  @ApiProperty({ format: 'date-time' })
  readonly createdAt!: string;

  @ApiProperty({ format: 'date-time' })
  readonly updatedAt!: string;
}

/** Builds the response field by field, so a field added to the record is not exposed by accident. */
export function toTournamentResponse(record: TournamentRecord): TournamentResponse {
  return {
    id: record.id,
    leagueId: record.leagueId,
    seasonId: record.seasonId,
    categoryId: record.categoryId,
    name: record.name,
    slug: record.slug,
    sport: record.sport,
    status: record.status,
    startsOn: record.startsOn,
    endsOn: record.endsOn,
    settings: record.settings,
    changeHistory: record.changeHistory.map((change) => ({
      at: change.at.toISOString(),
      actorId: change.actorId,
      field: change.field,
      from: change.from,
      to: change.to,
      reason: change.reason,
    })),
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  };
}
