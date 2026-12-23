import { PLAYER_LIMITS, type PlayerListQuery } from '@baseball-tournaments/contracts/baseball';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsString } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { IsOptionalButNotNull } from '../../../common/validation/is-optional-but-not-null.decorator';
import { MaxTextLength } from '../../../common/validation/text-length.decorator';
import { Trim } from '../../../common/validation/trim.decorator';

/**
 * `?page&limit&q` of the player list. Without `q`, or with an empty one, every player is listed. A
 * repeated `q` arrives as an array and fails `isString`, and `q[$ne]` is an unknown key, so only plain
 * text reaches the query.
 */
export class ListPlayersQueryDto extends PaginationQueryDto implements PlayerListQuery {
  @ApiPropertyOptional({
    maxLength: PLAYER_LIMITS.search.maxLength,
    description: 'Words the name must contain, in any order; case and accents are ignored.',
  })
  @Trim()
  @IsOptionalButNotNull()
  @IsString()
  @MaxTextLength(PLAYER_LIMITS.search.maxLength)
  readonly q?: string;
}
