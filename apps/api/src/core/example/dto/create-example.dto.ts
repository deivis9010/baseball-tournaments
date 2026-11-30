import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { EXAMPLE_DESCRIPTION_MAX_LENGTH, EXAMPLE_NAME_MAX_LENGTH } from '../schemas/example.schema';

/**
 * Body of `POST /api/examples`. The limits come from the schema, so the DTO and the database never
 * disagree. The schema also trims `name`; a name of only spaces passes here and the schema rejects it
 * (400 VALIDATION_FAILED either way). `description` may be omitted but not `null`.
 */
export class CreateExampleDto {
  @ApiProperty({ minLength: 1, maxLength: EXAMPLE_NAME_MAX_LENGTH, example: 'Fake example' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(EXAMPLE_NAME_MAX_LENGTH)
  readonly name!: string;

  @ApiPropertyOptional({ maxLength: EXAMPLE_DESCRIPTION_MAX_LENGTH })
  @IsOptionalButNotNull()
  @IsString()
  @MaxLength(EXAMPLE_DESCRIPTION_MAX_LENGTH)
  readonly description?: string;
}
