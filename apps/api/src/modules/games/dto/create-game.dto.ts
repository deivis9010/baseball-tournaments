import {
  CALENDAR_DATE_PATTERN,
  type CreateGameRequest,
  GAME_LIMITS,
  TIME_OF_DAY_PATTERN,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsMongoId, IsOptional, IsString, Matches } from 'class-validator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import type { CreateGameInput } from '../games.types';

/**
 * An abuse cap on the size of `umpireIds`, far above the rule (`GAME_LIMITS.umpires.maxItems`, 4): a
 * longer list answers 400 VALIDATION_FAILED (`arrayMaxSize`) and is never handed to the service, while
 * 5 to 50 items reach the rule and answer 400 GAME_UMPIRES_INVALID.
 */
export const UMPIRE_IDS_REQUEST_CAP = 50;

/**
 * Body of `POST /api/organizations/:organizationId/tournaments/:tournamentId/games`. The DTO only checks
 * the shapes (`isMongoId`, `matches` → 400 VALIDATION_FAILED). Whether the date exists (`2027-02-30`),
 * whether it falls within the tournament, whether both entries differ and exist, and whether the venue
 * is active are business rules of the service.
 *
 * `umpireIds` is only checked as an array of ObjectIds of at most `UMPIRE_IDS_REQUEST_CAP` items here (400
 * VALIDATION_FAILED); its length and
 * repeated umpires are a rule of the service (400 GAME_UMPIRES_INVALID), like two equal teams (400
 * GAME_TEAMS_SAME), so the client gets the code of the rule and not a generic validation error.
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

  @ApiPropertyOptional({
    type: [String],
    maxItems: GAME_LIMITS.umpires.maxItems,
    uniqueItems: true,
    example: ['665f1c2e8a1b2c3d4e5f6a82'],
    description:
      'ObjectIds of distinct active umpires of the league, without positions. More than ' +
      `${String(GAME_LIMITS.umpires.maxItems)} or a repeated umpire answers 400 GAME_UMPIRES_INVALID.`,
  })
  @IsOptionalButNotNull()
  @IsArray()
  @ArrayMaxSize(UMPIRE_IDS_REQUEST_CAP)
  @IsMongoId({ each: true })
  readonly umpireIds?: string[];

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: '665f1c2e8a1b2c3d4e5f6a83',
    description:
      'User id of an active account with a scorer membership of the league (409 GAME_SCORER_INVALID ' +
      'otherwise). Absent or null: no scorer. Only the board sees the scorer of a game.',
  })
  // `null` is a value here (no scorer, or remove it on an edit), so `@IsOptional()` and not
  // `@IsOptionalButNotNull()`.
  @IsOptional()
  @IsMongoId()
  readonly scorerId?: string | null;
}

/** The service input of a validated body, ids in lowercase (as they are stored). */
export function toCreateGameInput(dto: CreateGameDto): CreateGameInput {
  return {
    homeEntryId: dto.homeEntryId.toLowerCase(),
    awayEntryId: dto.awayEntryId.toLowerCase(),
    startDate: dto.startDate,
    startTime: dto.startTime,
    venueId: dto.venueId.toLowerCase(),
    ...(dto.umpireIds === undefined ? {} : { umpireIds: lowerCaseIds(dto.umpireIds) }),
    ...scorerOf(dto.scorerId),
  };
}

/** The scorer of a validated body: absent stays absent, `null` stays `null`, an id in lowercase. */
export function scorerOf(scorerId: string | null | undefined): { readonly scorerId?: string | null } {
  if (scorerId === undefined) return {};
  return { scorerId: scorerId === null ? null : scorerId.toLowerCase() };
}

/** Ids in lowercase, as they are stored, in the order sent. */
export function lowerCaseIds(ids: readonly string[]): string[] {
  return ids.map((id) => id.toLowerCase());
}
