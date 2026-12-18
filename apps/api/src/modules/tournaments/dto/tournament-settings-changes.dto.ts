import { SETTINGS_LIMITS, type TournamentSettingsChanges } from '@baseball-tournaments/contracts/baseball';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { GameTiebreakDto } from './game-tiebreak.dto';
import { RosterDeadlineDto } from './roster-deadline.dto';

/** Trims every string of an array; anything else is left for the validators to reject. */
const TrimEach = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) =>
    Array.isArray(value) ? value.map((item: unknown) => (typeof item === 'string' ? item.trim() : item)) : value,
  );

/**
 * `changes` of a settings change: any setting, each one whole, with the limits of `SETTINGS_LIMITS`.
 * Every key is optional; an absent key keeps the setting. `null` removes `rainMinInnings` or `innings`
 * (optional settings) and is rejected for every other one. `rosterDeadline` and `gameTiebreak` are
 * validated as whole objects, and an unknown key here or inside them → 400 (whitelist).
 */
export class TournamentSettingsChangesDto implements TournamentSettingsChanges {
  @ApiPropertyOptional({ minimum: SETTINGS_LIMITS.minAppearances.min, maximum: SETTINGS_LIMITS.minAppearances.max })
  @IsOptionalButNotNull()
  @IsInt()
  @Min(SETTINGS_LIMITS.minAppearances.min)
  @Max(SETTINGS_LIMITS.minAppearances.max)
  readonly minAppearances?: number;

  @ApiPropertyOptional()
  @IsOptionalButNotNull()
  @IsBoolean()
  readonly oneCategoryPerSeason?: boolean;

  @ApiPropertyOptional({ type: RosterDeadlineDto })
  @IsOptionalButNotNull()
  @IsObject()
  @ValidateNested()
  @Type(() => RosterDeadlineDto)
  readonly rosterDeadline?: RosterDeadlineDto;

  @ApiPropertyOptional({
    minimum: SETTINGS_LIMITS.transfersPerPlayer.min,
    maximum: SETTINGS_LIMITS.transfersPerPlayer.max,
  })
  @IsOptionalButNotNull()
  @IsInt()
  @Min(SETTINGS_LIMITS.transfersPerPlayer.min)
  @Max(SETTINGS_LIMITS.transfersPerPlayer.max)
  readonly transfersPerPlayer?: number;

  @ApiPropertyOptional({ minimum: SETTINGS_LIMITS.forfeitRuns.min, maximum: SETTINGS_LIMITS.forfeitRuns.max })
  @IsOptionalButNotNull()
  @IsInt()
  @Min(SETTINGS_LIMITS.forfeitRuns.min)
  @Max(SETTINGS_LIMITS.forfeitRuns.max)
  readonly forfeitRuns?: number;

  @ApiPropertyOptional()
  @IsOptionalButNotNull()
  @IsBoolean()
  readonly forfeitCredit?: boolean;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: SETTINGS_LIMITS.rainMinInnings.min,
    maximum: SETTINGS_LIMITS.rainMinInnings.max,
    description: '`null` removes the setting.',
  })
  // `@IsOptional` skips `null` too: here `null` means "remove the setting".
  @IsOptional()
  @IsInt()
  @Min(SETTINGS_LIMITS.rainMinInnings.min)
  @Max(SETTINGS_LIMITS.rainMinInnings.max)
  readonly rainMinInnings?: number | null;

  @ApiPropertyOptional({
    type: Number,
    nullable: true,
    minimum: SETTINGS_LIMITS.innings.min,
    maximum: SETTINGS_LIMITS.innings.max,
    description: '`null` removes the setting.',
  })
  @IsOptional()
  @IsInt()
  @Min(SETTINGS_LIMITS.innings.min)
  @Max(SETTINGS_LIMITS.innings.max)
  readonly innings?: number | null;

  @ApiPropertyOptional({ type: GameTiebreakDto })
  @IsOptionalButNotNull()
  @IsObject()
  @ValidateNested()
  @Type(() => GameTiebreakDto)
  readonly gameTiebreak?: GameTiebreakDto;

  @ApiPropertyOptional({
    type: [String],
    maxItems: SETTINGS_LIMITS.standingsTiebreakers.maxItems,
    description: `In order of use; each one trimmed, 1 to ${String(SETTINGS_LIMITS.standingsTiebreakers.maxLength)} characters.`,
  })
  @IsOptionalButNotNull()
  @TrimEach()
  @IsArray()
  @ArrayMaxSize(SETTINGS_LIMITS.standingsTiebreakers.maxItems)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  @MaxTextLength(SETTINGS_LIMITS.standingsTiebreakers.maxLength, { each: true })
  readonly standingsTiebreakers?: string[];
}

/** The settings of a validated `changes`: only the keys present, nested objects as plain copies. */
export function toTournamentSettingsChanges(dto: TournamentSettingsChangesDto): TournamentSettingsChanges {
  const { rosterDeadline, gameTiebreak, standingsTiebreakers } = dto;
  return {
    ...(dto.minAppearances === undefined ? {} : { minAppearances: dto.minAppearances }),
    ...(dto.oneCategoryPerSeason === undefined ? {} : { oneCategoryPerSeason: dto.oneCategoryPerSeason }),
    ...(rosterDeadline === undefined
      ? {}
      : { rosterDeadline: { days: rosterDeadline.days, time: rosterDeadline.time } }),
    ...(dto.transfersPerPlayer === undefined ? {} : { transfersPerPlayer: dto.transfersPerPlayer }),
    ...(dto.forfeitRuns === undefined ? {} : { forfeitRuns: dto.forfeitRuns }),
    ...(dto.forfeitCredit === undefined ? {} : { forfeitCredit: dto.forfeitCredit }),
    ...(dto.rainMinInnings === undefined ? {} : { rainMinInnings: dto.rainMinInnings }),
    ...(dto.innings === undefined ? {} : { innings: dto.innings }),
    ...(gameTiebreak === undefined
      ? {}
      : {
          gameTiebreak: {
            method: gameTiebreak.method,
            ...(gameTiebreak.maxExtraInnings === undefined ? {} : { maxExtraInnings: gameTiebreak.maxExtraInnings }),
          },
        }),
    ...(standingsTiebreakers === undefined ? {} : { standingsTiebreakers: [...standingsTiebreakers] }),
  };
}
