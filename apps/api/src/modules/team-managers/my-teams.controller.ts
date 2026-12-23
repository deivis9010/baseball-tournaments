import type { MyTeamResponse } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Controller, Get, Query } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated-response.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import { OrganizationMember } from '../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { MyTeamResponseDto, toMyTeamResponse } from './dto/my-team-response.dto';
import { MyTeamsService } from './my-teams.service';

/** Route of the resource, under the global prefix. */
export const MY_TEAMS_ROUTE = 'organizations/:organizationId/my-teams';

/**
 * `GET /api/organizations/:organizationId/my-teams`: the teams the signed-in account manages in the
 * league, each with its open tournaments. Any member may call it (`@OrganizationMember()`): the answer
 * only holds the caller's own teams, so a scorer or a board member without a manager membership gets
 * an empty page.
 */
@ApiTags('team-managers')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiUnauthorizedResponse({ description: 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.' })
@Controller(MY_TEAMS_ROUTE)
export class MyTeamsController {
  constructor(private readonly myTeams: MyTeamsService) {}

  @Get()
  @OrganizationMember()
  @ApiPaginatedResponse(MyTeamResponseDto)
  @ApiBadRequestResponse({ description: 'VALIDATION_FAILED: invalid query or organization id (`details.fields`).' })
  @ApiForbiddenResponse({
    description: 'FORBIDDEN: not a member of this organization. PASSWORD_CHANGE_REQUIRED: change it first.',
  })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: PaginationQueryDto,
  ): Promise<PaginatedResponse<MyTeamResponse>> {
    const page = await this.myTeams.findPage(user, organizationId, { page: query.page, limit: query.limit });
    return { ...page, items: page.items.map(toMyTeamResponse) };
  }
}
