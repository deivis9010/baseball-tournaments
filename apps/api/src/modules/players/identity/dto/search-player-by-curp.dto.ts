import {
  CURP_INPUT_MAX_LENGTH,
  CURP_LENGTH,
  type SearchPlayerByCurpRequest,
} from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';
import { MaxTextLength } from '../../../../common/validation/text-length.decorator';

/**
 * Body of `POST /api/organizations/:organizationId/players/search-by-curp`. Only the type is checked here;
 * the service normalizes the CURP and throws `PLAYER_CURP_INVALID` when it is not one.
 */
export class SearchPlayerByCurpDto implements SearchPlayerByCurpRequest {
  @ApiProperty({
    description: `The ${String(CURP_LENGTH)} characters of the CURP; case and outer spaces do not matter.`,
    maxLength: CURP_INPUT_MAX_LENGTH,
  })
  @MaxTextLength(CURP_INPUT_MAX_LENGTH)
  @IsString()
  readonly curp!: string;
}
