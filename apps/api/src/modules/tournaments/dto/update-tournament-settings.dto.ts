import {
  SETTINGS_CHANGE_REASON_MAX_LENGTH,
  type UpdateTournamentSettingsRequest,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsNotEmpty, IsObject, IsString, ValidateNested } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import { noSettingChanges } from '../tournament-settings-diff';
import type { ChangeSettingsInput } from '../tournaments.types';
import { TournamentSettingsChangesDto, toTournamentSettingsChanges } from './tournament-settings-changes.dto';

/**
 * Body of `PATCH /api/organizations/:organizationId/tournaments/:id/settings`: the settings to change
 * and why. `changes` and `reason` are required; `settings`, `changeHistory` or any other key → 400
 * (whitelist). A `changes` without any setting is rejected by `toChangeSettingsInput`; one whose
 * settings equal the current ones, by the service.
 */
export class UpdateTournamentSettingsDto implements UpdateTournamentSettingsRequest {
  @ApiProperty({ type: TournamentSettingsChangesDto, description: 'At least one setting, each one whole.' })
  @IsObject()
  @ValidateNested()
  @Type(() => TournamentSettingsChangesDto)
  readonly changes!: TournamentSettingsChangesDto;

  @ApiProperty({
    minLength: 1,
    maxLength: SETTINGS_CHANGE_REASON_MAX_LENGTH,
    example: 'Fake reason: agreed at the board meeting',
    description: 'Shown with the change in the visible rules; never written to the audit log.',
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(SETTINGS_CHANGE_REASON_MAX_LENGTH)
  readonly reason!: string;
}

/**
 * The service input of a validated body. A `changes` without any setting → 400 VALIDATION_FAILED
 * (`atLeastOneField` on each `changes.<setting>`), the same answer as a change that changes nothing.
 */
export function toChangeSettingsInput(dto: UpdateTournamentSettingsDto): ChangeSettingsInput {
  const changes = toTournamentSettingsChanges(dto.changes);
  if (Object.keys(changes).length === 0) throw noSettingChanges();
  return { changes, reason: dto.reason };
}
