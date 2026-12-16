import { type RosterDeadline, SETTINGS_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Matches, Max, Min } from 'class-validator';

/** `rosterDeadline` of a settings change, always whole: `days` after the game day at `time` (`HH:mm`). */
export class RosterDeadlineDto implements RosterDeadline {
  @ApiProperty({
    minimum: SETTINGS_LIMITS.rosterDeadlineDays.min,
    maximum: SETTINGS_LIMITS.rosterDeadlineDays.max,
    example: 2,
  })
  @IsInt()
  @Min(SETTINGS_LIMITS.rosterDeadlineDays.min)
  @Max(SETTINGS_LIMITS.rosterDeadlineDays.max)
  readonly days!: number;

  @ApiProperty({ pattern: SETTINGS_LIMITS.rosterDeadlineTime.source, example: '23:59' })
  @IsString()
  @Matches(SETTINGS_LIMITS.rosterDeadlineTime)
  readonly time!: string;
}
