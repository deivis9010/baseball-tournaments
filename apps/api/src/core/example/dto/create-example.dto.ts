import type { CreateExampleRequest } from '@baseball-tournaments/contracts/core';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString } from 'class-validator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import type { CreateExampleInput } from '../example.types';
import { EXAMPLE_DESCRIPTION_MAX_LENGTH, EXAMPLE_NAME_MAX_LENGTH } from '../schemas/example.schema';

/**
 * Body of `POST /api/organizations/:organizationId/examples`. The limits come from the schema, so the DTO and the database never
 * disagree. `name` and `description` are trimmed before validation, so a name of only spaces fails
 * `isNotEmpty` here (400 VALIDATION_FAILED). `description` may be omitted but not `null`; an empty
 * one (only spaces included) means "no description" (see `toCreateExampleInput`).
 */
export class CreateExampleDto implements CreateExampleRequest {
  @ApiProperty({ minLength: 1, maxLength: EXAMPLE_NAME_MAX_LENGTH, example: 'Fake example' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxTextLength(EXAMPLE_NAME_MAX_LENGTH)
  readonly name!: string;

  @ApiPropertyOptional({ maxLength: EXAMPLE_DESCRIPTION_MAX_LENGTH })
  @Trim()
  @IsOptionalButNotNull()
  @IsString()
  @MaxTextLength(EXAMPLE_DESCRIPTION_MAX_LENGTH)
  readonly description?: string;
}

/**
 * The service input of a validated body. An omitted or empty (after trim) `description` stays absent
 * (not `undefined`, not `''`), so the key is never stored.
 */
export function toCreateExampleInput(dto: CreateExampleDto): CreateExampleInput {
  return {
    name: dto.name,
    ...(dto.description === undefined || dto.description === '' ? {} : { description: dto.description }),
  };
}
