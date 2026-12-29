import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';

/** `'true'` / `'false'` of a query string as a boolean; anything else as it is, so `isBoolean` rejects it. */
function toQueryBoolean({ value }: { value: unknown }): unknown {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}

/** `?page&limit&active` of the umpire list. Without `active` every umpire is listed. */
export class ListUmpiresQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ type: 'boolean', description: 'Only the active (`true`) or inactive (`false`) ones.' })
  @Transform(toQueryBoolean)
  @IsOptionalButNotNull()
  @IsBoolean()
  readonly active?: boolean;
}
