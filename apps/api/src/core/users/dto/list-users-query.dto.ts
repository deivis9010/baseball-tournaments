import type { ListUsersQuery } from '@baseball-tournaments/contracts/core';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsString } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';
import { USER_EMAIL_MAX_LENGTH } from '../schemas/user.schema';

/**
 * `?page&limit&email` of the account list (super admin only). Without `email`, or with an empty one,
 * every account is listed. A repeated `email` arrives as an array and fails `isString`, and
 * `email[$ne]` is an unknown key, so only plain text reaches the query; the repository matches it
 * literally as a prefix.
 */
export class ListUsersQueryDto extends PaginationQueryDto implements ListUsersQuery {
  @ApiPropertyOptional({
    maxLength: USER_EMAIL_MAX_LENGTH,
    example: 'ana',
    description: 'Start of the email, in any case; matched literally.',
  })
  @Trim()
  @IsOptionalButNotNull()
  @IsString()
  @MaxTextLength(USER_EMAIL_MAX_LENGTH)
  readonly email?: string;
}
