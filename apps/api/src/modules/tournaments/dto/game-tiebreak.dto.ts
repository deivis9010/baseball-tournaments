import {
  GAME_TIEBREAK_METHODS,
  type GameTiebreak,
  type GameTiebreakMethod,
  SETTINGS_LIMITS,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, Max, Min } from 'class-validator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';

/** `gameTiebreak` of a settings change, always whole: without `maxExtraInnings` there is no cap. */
export class GameTiebreakDto implements GameTiebreak {
  @ApiProperty({ enum: Object.values(GAME_TIEBREAK_METHODS) })
  @IsIn(Object.values(GAME_TIEBREAK_METHODS))
  readonly method!: GameTiebreakMethod;

  @ApiPropertyOptional({
    minimum: SETTINGS_LIMITS.maxExtraInnings.min,
    maximum: SETTINGS_LIMITS.maxExtraInnings.max,
    description: 'Absent: no cap on extra innings.',
  })
  @IsOptionalButNotNull()
  @IsInt()
  @Min(SETTINGS_LIMITS.maxExtraInnings.min)
  @Max(SETTINGS_LIMITS.maxExtraInnings.max)
  readonly maxExtraInnings?: number;
}
