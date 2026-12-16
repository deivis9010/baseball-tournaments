import type { TeamResponse } from '@baseball-tournaments/contracts/baseball';
import type { PaginatedResponse } from '@baseball-tournaments/contracts/core';
import { Body, Controller, Get, Param, Patch, Post, Query, Req } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ApiPaginatedResponse } from '../../common/decorators/api-paginated-response.decorator';
import { ParseObjectIdPipe } from '../../common/pipes/parse-object-id.pipe';
import type { AuthenticatedUser } from '../../core/auth/authenticated-user';
import { OrganizationAdmin, OrganizationMember } from '../../core/auth/decorators/access-policy.decorators';
import { CurrentOrganizationId, CurrentUser } from '../../core/auth/decorators/current-user.decorator';
import { type AuthRequest, auditContextOf } from '../../core/auth/request-context';
import { CreateTeamDto, toCreateTeamInput } from './dto/create-team.dto';
import { ListTeamsQueryDto } from './dto/list-teams-query.dto';
import { TeamResponseDto, toTeamResponse } from './dto/team-response.dto';
import { toUpdateTeamInput, UpdateTeamDto } from './dto/update-team.dto';
import { TeamsService } from './teams.service';

/** Route of the resource, under the global prefix: `/api/organizations/:organizationId/teams`. */
export const TEAMS_ROUTE = 'organizations/:organizationId/teams';

const VALIDATION_FAILED = 'VALIDATION_FAILED: invalid body, query, organization id or id (`details.fields`).';
const NOT_FOUND = 'TEAM_NOT_FOUND: no team with this id in this league.';
const WRITE_NOT_FOUND = `${NOT_FOUND} ORGANIZATION_NOT_FOUND: no organization with this id.`;
const TAKEN =
  'TEAM_NAME_TAKEN: another team of this league has this name (case ignored). ' +
  'TEAM_SLUG_TAKEN: another team of this league has this slug.';
const UNAUTHENTICATED = 'UNAUTHENTICATED: missing, invalid, expired or revoked access token.';
const READ_FORBIDDEN = 'FORBIDDEN: not a member of this organization. PASSWORD_CHANGE_REQUIRED: change it first.';
const WRITE_FORBIDDEN = 'FORBIDDEN: no admin role in this organization. PASSWORD_CHANGE_REQUIRED: change it first.';

/**
 * The league's teams under `/api/organizations/:organizationId/teams`. HTTP only: it maps each DTO to
 * the service input, passes the caller as the audit actor and maps records to responses. Members read
 * (`@OrganizationMember()`), the board writes (`@OrganizationAdmin()`); a super admin passes both. The
 * service filters every query by the route's organization. There is no DELETE: a team is deactivated
 * with `PATCH { active: false }`, so a DELETE answers 404 ROUTE_NOT_FOUND like any unknown route.
 */
@ApiTags('teams')
@ApiBearerAuth()
@ApiParam({ name: 'organizationId', description: 'ObjectId of the organization (league).' })
@ApiUnauthorizedResponse({ description: UNAUTHENTICATED })
@Controller(TEAMS_ROUTE)
export class TeamsController {
  constructor(private readonly teams: TeamsService) {}

  @Post()
  @OrganizationAdmin()
  @ApiCreatedResponse({ type: TeamResponseDto, description: 'The team starts active; colors are stored lowercase.' })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: 'ORGANIZATION_NOT_FOUND: no organization with this id.' })
  @ApiConflictResponse({ description: TAKEN })
  async create(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateTeamDto,
    @Req() req: AuthRequest,
  ): Promise<TeamResponse> {
    const created = await this.teams.create(organizationId, toCreateTeamInput(dto), auditContextOf(user, req));
    return toTeamResponse(created);
  }

  @Get()
  @OrganizationMember()
  @ApiPaginatedResponse(TeamResponseDto)
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  async findPage(
    @CurrentOrganizationId() organizationId: string,
    @Query() query: ListTeamsQueryDto,
  ): Promise<PaginatedResponse<TeamResponse>> {
    const page = await this.teams.findPage(organizationId, query.active === undefined ? {} : { active: query.active }, {
      page: query.page,
      limit: query.limit,
    });
    return { ...page, items: page.items.map(toTeamResponse) };
  }

  @Get(':id')
  @OrganizationMember()
  @ApiParam({ name: 'id', description: 'ObjectId of the team.' })
  @ApiOkResponse({ type: TeamResponseDto })
  @ApiBadRequestResponse({ description: VALIDATION_FAILED })
  @ApiForbiddenResponse({ description: READ_FORBIDDEN })
  @ApiNotFoundResponse({ description: NOT_FOUND })
  async findById(
    @CurrentOrganizationId() organizationId: string,
    @Param('id', ParseObjectIdPipe) id: string,
  ): Promise<TeamResponse> {
    return toTeamResponse(await this.teams.findById(organizationId, id));
  }

  @Patch(':id')
  @OrganizationAdmin()
  @ApiParam({ name: 'id', description: 'ObjectId of the team.' })
  @ApiOkResponse({ type: TeamResponseDto })
  @ApiBadRequestResponse({ description: `${VALIDATION_FAILED} A body without fields → \`atLeastOneField\`.` })
  @ApiForbiddenResponse({ description: WRITE_FORBIDDEN })
  @ApiNotFoundResponse({ description: WRITE_NOT_FOUND })
  @ApiConflictResponse({ description: TAKEN })
  async update(
    @CurrentOrganizationId() organizationId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseObjectIdPipe) id: string,
    @Body() dto: UpdateTeamDto,
    @Req() req: AuthRequest,
  ): Promise<TeamResponse> {
    const updated = await this.teams.update(organizationId, id, toUpdateTeamInput(dto), auditContextOf(user, req));
    return toTeamResponse(updated);
  }
}
