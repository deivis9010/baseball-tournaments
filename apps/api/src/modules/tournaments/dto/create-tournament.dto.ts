import {
  CALENDAR_DATE_PATTERN,
  type CreateTournamentRequest,
  SLUG_PATTERN,
  TOURNAMENT_LIMITS,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { IsMongoId, IsNotEmpty, IsString, Matches } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { CreateTournamentInput } from '../tournaments.types';

/**
 * Body of `POST /api/organizations/:organizationId/tournaments`. Limits come from the contracts, so the
 * DTO, the schema and the web forms agree. Strings are trimmed before validation.
 *
 * Dates: the DTO only checks the shape `YYYY-MM-DD` (`matches` → 400 VALIDATION_FAILED). Whether the
 * date exists (`2026-02-30`), the order of the two dates and the season's year are business rules of
 * `validateTournamentDates` (400 with its own code), so a well-formed date always reaches them.
 */
export class CreateTournamentDto implements CreateTournamentRequest {
  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7c', description: 'ObjectId of a season of the league.' })
  @IsMongoId()
  readonly seasonId!: string;

  @ApiProperty({ example: '665f1c2e8a1b2c3d4e5f6a7d', description: 'ObjectId of an active category of the league.' })
  @IsMongoId()
  readonly categoryId!: string;

  @ApiProperty({
    minLength: TOURNAMENT_LIMITS.name.minLength,
    maxLength: TOURNAMENT_LIMITS.name.maxLength,
    example: 'Fake Aluminum 2026',
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(TOURNAMENT_LIMITS.name.maxLength)
  readonly name!: string;

  @ApiProperty({ pattern: SLUG_PATTERN.source, example: 'fake-aluminum-2026' })
  @Trim()
  @IsString()
  @Matches(SLUG_PATTERN)
  readonly slug!: string;

  @ApiProperty({ format: 'date', example: '2026-03-01', description: 'Inside the season year.' })
  @IsString()
  @Matches(CALENDAR_DATE_PATTERN)
  readonly startsOn!: string;

  @ApiProperty({ format: 'date', example: '2026-07-31', description: 'Not before startsOn, at most the next year.' })
  @IsString()
  @Matches(CALENDAR_DATE_PATTERN)
  readonly endsOn!: string;
}

/** The service input of a validated body, ids in lowercase (as they are stored). */
export function toCreateTournamentInput(dto: CreateTournamentDto): CreateTournamentInput {
  return {
    seasonId: dto.seasonId.toLowerCase(),
    categoryId: dto.categoryId.toLowerCase(),
    name: dto.name,
    slug: dto.slug,
    startsOn: dto.startsOn,
    endsOn: dto.endsOn,
  };
}
