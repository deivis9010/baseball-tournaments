import { HEX_COLOR_PATTERN, type TeamColors } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsString, Matches } from 'class-validator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { Trim } from '../../../common/validation/trim.decorator';

/**
 * `colors` of a team, always sent whole: `primary` is required, `secondary` may be omitted but not
 * `null`. Each one is `#rrggbb` in either case (`HEX_COLOR_PATTERN`); `toTeamColors` lowercases them.
 * An unknown key → 400 (whitelist).
 */
export class TeamColorsDto implements TeamColors {
  @ApiProperty({ pattern: HEX_COLOR_PATTERN.source, example: '#1a2b3c' })
  @Trim()
  @IsString()
  @Matches(HEX_COLOR_PATTERN)
  readonly primary!: string;

  @ApiPropertyOptional({ pattern: HEX_COLOR_PATTERN.source, example: '#ffffff' })
  @Trim()
  @IsOptionalButNotNull()
  @IsString()
  @Matches(HEX_COLOR_PATTERN)
  readonly secondary?: string;
}

/**
 * A plain copy of validated colors in lowercase, so `#AABBCC` and `#aabbcc` are the same value and the
 * DTO instance never reaches the service. An omitted `secondary` stays absent.
 */
export function toTeamColors(dto: TeamColorsDto): TeamColors {
  return {
    primary: dto.primary.toLowerCase(),
    ...(dto.secondary === undefined ? {} : { secondary: dto.secondary.toLowerCase() }),
  };
}
