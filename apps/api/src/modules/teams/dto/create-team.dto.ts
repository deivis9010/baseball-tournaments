import { type CreateTeamRequest, SLUG_PATTERN, TEAM_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNotEmpty, IsObject, IsString, Matches, ValidateNested } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { CreateTeamInput } from '../teams.types';
import { TeamColorsDto, toTeamColors } from './team-colors.dto';

/**
 * Body of `POST /api/organizations/:organizationId/teams`. Limits come from the contracts, so the DTO,
 * the schema and the web forms agree. Strings are trimmed before validation, so a name of only spaces
 * fails `isNotEmpty`. Every field is required: the board chooses the `slug` (`SLUG_PATTERN`, never
 * generated) and `colors` is validated as a whole object.
 */
export class CreateTeamDto implements CreateTeamRequest {
  @ApiProperty({
    minLength: TEAM_LIMITS.name.minLength,
    maxLength: TEAM_LIMITS.name.maxLength,
    example: 'Fake Lions',
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(TEAM_LIMITS.name.maxLength)
  readonly name!: string;

  @ApiProperty({ pattern: SLUG_PATTERN.source, example: 'fake-lions' })
  @Trim()
  @IsString()
  @Matches(SLUG_PATTERN)
  readonly slug!: string;

  @ApiProperty({ type: TeamColorsDto })
  @IsObject()
  @ValidateNested()
  @Type(() => TeamColorsDto)
  readonly colors!: TeamColorsDto;
}

/** The service input of a validated body, with the colors in lowercase. */
export function toCreateTeamInput(dto: CreateTeamDto): CreateTeamInput {
  return { name: dto.name, slug: dto.slug, colors: toTeamColors(dto.colors) };
}
