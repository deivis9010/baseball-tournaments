import { type CreateUmpireRequest, UMPIRE_LIMITS } from '@baseball-tournaments/contracts/baseball';
import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { CreateUmpireInput } from '../umpires.types';

/**
 * Body of `POST /api/organizations/:organizationId/umpires`: only the name (no contact data, no
 * position). Limits come from the contracts, so the DTO, the schema and the web form agree. The name is
 * trimmed before validation, so a name of only spaces fails `isNotEmpty`.
 */
export class CreateUmpireDto implements CreateUmpireRequest {
  @ApiProperty({
    minLength: UMPIRE_LIMITS.name.minLength,
    maxLength: UMPIRE_LIMITS.name.maxLength,
    example: 'Fake Umpire 1',
  })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(UMPIRE_LIMITS.name.maxLength)
  readonly name!: string;
}

/** The service input of a validated body. */
export function toCreateUmpireInput(dto: CreateUmpireDto): CreateUmpireInput {
  return { name: dto.name };
}
