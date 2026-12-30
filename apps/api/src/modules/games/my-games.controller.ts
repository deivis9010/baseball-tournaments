import { LEAGUE_ROLES, type MyGameResponse } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Controller, Get, Header, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated-response.decorator';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import { OrganizationRoles } from '../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { ListMyGamesQueryDto, toMyGamesFilter } from './dto/list-my-games-query.dto';
import { MyGameResponseDto, toMyGameResponse } from './dto/my-game-response.dto';
import { MyGamesService } from './my-games.service';

/** Route of the resource, under the global prefix. */
export const MY_GAMES_ROUTE = 'organizations/:organizationId/my-games';

/**
 * `GET /api/organizations/:organizationId/my-games`: the games of the league assigned to the signed-in
 * scorer, across every tournament, in start order. Only a `scorer` membership of the league passes
 * (`@OrganizationRoles(scorer)`; a super admin passes too and the service gives it an empty page unless
 * it also holds the scorer role). `Cache-Control: no-store`: the answer is personal. HTTP only: the
 * membership check and the query live in the service.
 */
@ApiTags('games')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.' })
@Controller(MY_GAMES_ROUTE)
export class MyGamesController {
  constructor(private readonly myGames: MyGamesService) {}

  @Get()
  @OrganizationRoles(LEAGUE_ROLES.SCORER)
  @Header('Cache-Control', 'no-store')
  @ApiPaginatedResponse(MyGameResponseDto)
  @ApiBadRequestResponse({
    description:
      'VALIDATION_FAILED: invalid query (a `status` other than scheduled, returned, submitted or published) ' +
      'or organization id (`details.fields`).',
  })
  @ApiForbiddenResponse({
    description: 'FORBIDDEN: no scorer role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.',
  })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: ListMyGamesQueryDto,
  ): Promise<PaginatedResponse<MyGameResponse>> {
    const page = await this.myGames.findPage(organizationId, user.id, toMyGamesFilter(query), {
      page: query.page,
      limit: query.limit,
    });
    return { ...page, items: page.items.map(toMyGameResponse) };
  }
}
