import {
  CALENDAR_DATE_PATTERN,
  type CreateGameRequest,
  TIME_OF_DAY_PATTERN,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { IsMongoId, IsString, Matches } from 'class-validator';
import type { CreateGameInput } from '../games.types';

/**
 * Body of `POST /api/organizations/:organizationId/tournaments/:tournamentId/games`. The DTO only checks
 * the shapes (`isMongoId`, `matches` → 400 VALIDATION_FAILED). Whether the date exists (`2027-02-30`),
 * whether it falls within the tournament, whether both entries differ and exist, and whether the venue
 * is active are business rules of the service.
 */
export class CreateGameDto implements CreateGameRequest {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7f', description: 'ObjectId of a team entry of the tournament.' })
  @IsMongoId()
  readonly homeEntryId!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a80', description: 'ObjectId of another team entry.' })
  @IsMongoId()
  readonly awayEntryId!: string;

  @ApiProperty({
    format: 'date',
    example: '2027-03-07',
    description: "League date, within the tournament's startsOn and endsOn; past dates are allowed.",
  })
  @IsString()
  @Matches(CALENDAR_DATE_PATTERN)
  readonly startDate!: string;

  @ApiProperty({ pattern: TIME_OF_DAY_PATTERN.source, example: '10:00', description: 'League time, 24-hour clock.' })
  @IsString()
  @Matches(TIME_OF_DAY_PATTERN)
  readonly startTime!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a81', description: 'ObjectId of an active venue of the league.' })
  @IsMongoId()
  readonly venueId!: string;
}

/** The service input of a validated body, ids in lowercase (as they are stored). */
export function toCreateGameInput(dto: CreateGameDto): CreateGameInput {
  return {
    homeEntryId: dto.homeEntryId.toLowerCase(),
    awayEntryId: dto.awayEntryId.toLowerCase(),
    startDate: dto.startDate,
    startTime: dto.startTime,
    venueId: dto.venueId.toLowerCase(),
  };
}
