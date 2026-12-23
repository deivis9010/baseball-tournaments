import {
  CURP_INPUT_MAX_LENGTH,
  CURP_LENGTH,
  CURP_NOTICE_VERSION,
  type SetPlayerIdentityRequest,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsString } from 'class-validator';
import { IsOptionalButNotNull } from '../../../../common/validation/is-optional-but-not-null.decorator';
import { MaxTextLength } from '../../../../common/validation/text-length.decorator';
import type { SetIdentityInput } from '../player-identity.types';

/**
 * Body of `PUT /api/organizations/:organizationId/players/:id/identity`. Only the types are checked here;
 * the CURP and the notice have their own codes, which the service throws. `noticeAccepted` is wider than
 * in the contract because a client may send `false`.
 */
export class SetPlayerIdentityDto implements Omit<SetPlayerIdentityRequest, 'noticeAccepted'> {
  @ApiProperty({
    description: `The ${String(CURP_LENGTH)} characters of the CURP; case and outer spaces do not matter.`,
    maxLength: CURP_INPUT_MAX_LENGTH,
  })
  @MaxTextLength(CURP_INPUT_MAX_LENGTH)
  @IsString()
  readonly curp!: string;

  @ApiProperty({ example: CURP_NOTICE_VERSION, description: 'Version of the privacy notice that was shown.' })
  @IsString()
  readonly noticeVersion!: string;

  @ApiProperty({ description: 'Must be `true`.' })
  @IsBoolean()
  readonly noticeAccepted!: boolean;

  @ApiPropertyOptional({ description: '`true` corrects the CURP the player already has.' })
  @IsOptionalButNotNull()
  @IsBoolean()
  readonly replace?: boolean;
}

export function toSetIdentityInput(dto: SetPlayerIdentityDto): SetIdentityInput {
  return {
    curp: dto.curp,
    noticeVersion: dto.noticeVersion,
    noticeAccepted: dto.noticeAccepted,
    replace: dto.replace ?? false,
  };
}
